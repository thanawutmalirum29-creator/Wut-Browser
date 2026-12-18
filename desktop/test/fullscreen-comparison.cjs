'use strict'
// Run the identical native acceptance against immutable original and repaired
// source. Only the specific observed control failure is a negative control.
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const {createWriteStream} = require('node:fs')
const {createHash} = require('node:crypto')
const {spawn, execFile} = require('node:child_process')
const {promisify} = require('node:util')
const execFileAsync = promisify(execFile)
const root = path.resolve(__dirname,'../..')
const baseline = 'eefcbb041b2a285bc1145794867d6aa33c948ba8'
const baselineTree = '26aef40623b7afb5bad8d280fa76d1f26ba35428'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function classifyBaseline(report, exitCode) {
  assert.equal(exitCode,1,'Baseline must preserve a real failed native run')
  assert.equal(report.status,'failed')
  assert.equal(report.platform,'win32')
  assert.equal(report.source.commit,baseline)
  assert.equal(report.source.tree,baselineTree)
  assert.equal(report.expectedCycles,20)
  assert.equal(report.cleanupFailure,undefined,'A cleanup error cannot be accepted as the regression')
  assert.deepEqual(report.errors,[],'Native setup/observation errors cannot be accepted as the regression')
  const entry=report.cycles.at(-1),failure=report.failureState,message=report.failure.message
  assert.ok(entry?.entered && (entry.entered.window||entry.entered.website),'Baseline never entered native fullscreen')
  assert.ok(failure && (failure.window||failure.website||failure.shell.document),'Baseline did not retain the failing fullscreen state')
  assert.ok(report.captures.some(c=>c.file==='failure.png' && c.fixtureColorSamples[entry.tab]>64 && /^[a-f0-9]{64}$/.test(c.sha256)),
    'Baseline failure requires its actual native composite capture')
  if(message==='Expected exactly one visible native fullscreen exit overlay') {
    assert.equal(entry.exit,'overlay')
    assert.ok(report.completedCycles>=5,'Overlay absence alone cannot replace the preceding native key cases')
    return {kind:'native-overlay-missing',cycle:entry.cycle}
  }
  assert.ok(['Escape','F11'].includes(entry.exit))
  assert.equal(message,'Native fullscreen did not exit through '+entry.exit)
  assert.equal(entry.input?.action,'key')
  assert.equal(entry.input.key,entry.exit)
  assert.equal(entry.input.events,2)
  assert.equal(entry.input.foreground,true)
  assert.equal(entry.input.processId,report.native.process)
  assert.equal(entry.focus.view,true)
  assert.ok(report.trace.some(e=>e.event==='native-key'&&e.wc===entry.focus.id&&e.key===entry.exit&&e.type==='keyDown'&&e.at>=entry.startedAt),
    'The OS control key must have reached the actual focused native child')
  return {kind:'native-control-did-not-exit',key:entry.exit,cycle:entry.cycle}
}

async function command(executable,args,cwd,log,env=process.env) {
  const stream=createWriteStream(log,{flags:'wx'})
  const child=spawn(executable,args,{cwd,env,windowsHide:true,stdio:['ignore','pipe','pipe']})
  child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false})
  let spawnError,logError
  child.on('error',error=>{spawnError=error})
  stream.on('error',error=>{logError=error;child.kill()})
  const result=await new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})))
  await new Promise(resolve=>{if(stream.closed)resolve();else stream.end(resolve)})
  if(spawnError)throw spawnError
  if(logError)throw logError
  return result
}

async function run() {
  const output=path.resolve(process.env.WUT_FULLSCREEN_EVIDENCE||path.join(root,'evidence/desktop/fullscreen-comparison'))
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.mkdir(output)
  const receipt={schema:1,status:'running',baseline:{commit:baseline,tree:baselineTree},harness:{},dependencies:{},errors:[]}
  const save=()=>fs.writeFile(path.join(output,'comparison.json'),JSON.stringify(receipt,null,2)+'\n')
  let original,temporary,failure
  const git=async(args,cwd=root)=>(await execFileAsync('git',args,{cwd,maxBuffer:8*1024*1024})).stdout.trim()
  try {
    assert.equal(process.platform,'win32','The comparison must run on Windows')
    try {await git(['cat-file','-e',baseline+'^{commit}'])}
    catch {await git(['fetch','--no-tags','--depth=1','origin',baseline])}
    // Windows' per-user TEMP can use an 8.3 alias (RUNNER~1). The frozen
    // Vite config reads URL pathnames, so build on the runner workspace drive.
    temporary=await fs.mkdtemp(path.join(process.env.RUNNER_TEMP || os.tmpdir(),'wut-fullscreen-baseline-'))
    original=path.join(temporary,'source')
    await git(['worktree','add','--detach','--no-checkout',original,baseline])
    await git(['sparse-checkout','set','--cone','desktop','web','cloud','scripts','app/src/main/assets/cloud'],original)
    await git(['checkout','--detach',baseline],original)
    assert.equal(await git(['rev-parse','HEAD'],original),baseline)
    assert.equal(await git(['rev-parse','HEAD^{tree}'],original),baselineTree)
    receipt.baseline.worktree=original
    for(const relative of ['desktop/test/fullscreen-native.cjs','desktop/test/windows-native-input.ps1','desktop/test/windows-keyboard.cjs']) {
      const bytes=await fs.readFile(path.join(root,relative))
      await fs.writeFile(path.join(original,relative),bytes,{flag:'wx'})
      assert.equal(digest(await fs.readFile(path.join(original,relative))),digest(bytes))
      receipt.harness[relative]=digest(bytes)
    }
    for(const directory of ['desktop','web','cloud/public']) {
      const current=await fs.readFile(path.join(root,directory,'package-lock.json'))
      const previous=await fs.readFile(path.join(original,directory,'package-lock.json'))
      // Only the two root application version fields change for a release.
      // Compare every locked dependency, URL and integrity field unchanged.
      const originalLock=JSON.parse(previous), candidateLock=JSON.parse(current)
      for(const lock of [originalLock,candidateLock]) {
        assert.equal(lock.version,lock.packages[''].version)
        delete lock.version
        delete lock.packages[''].version
      }
      assert.deepEqual(candidateLock,originalLock,'Baseline dependencies must match the candidate exactly')
      const target=await fs.realpath(path.join(root,directory,'node_modules'))
      await fs.symlink(target,path.join(original,directory,'node_modules'),'junction')
      receipt.dependencies[directory]={lockSha256:digest(current),baselineLockSha256:digest(previous),target}
    }
    // The frozen 0.3.6 shell optionally embeds the old Pages archive from
    // v0.2.0, which is no longer published. Build its local source shell
    // for the native fullscreen fixture. Keep CI and release builds intact.
    const localShell={...process.env}
    delete localShell.GITHUB_ACTIONS
    delete localShell.CF_PAGES
    delete localShell.WUT_STABLE_ARCHIVE
    receipt.baseline.webBuild='source-only'
    const build=await command('cmd.exe',['/d','/s','/c','npm run build'],path.join(original,'web'),path.join(output,'baseline-build.log'),localShell)
    assert.equal(build.code,0,'The original Web build must succeed before a native negative control')
    const sync=await command(process.execPath,['desktop/scripts/sync.cjs'],original,path.join(output,'baseline-sync.log'))
    assert.equal(sync.code,0,'The original Desktop sync must succeed')
    const before=await git(['diff','--name-only'],original)
    assert.equal(before,'','The original product and tests must remain byte-identical')
    const baselineOutput=path.join(output,'baseline')
    const result=await command(process.execPath,['desktop/test/fullscreen-native.cjs'],original,path.join(output,'baseline-original.log'),
      {...process.env,WUT_DESKTOP_EXE:'',WUT_FULLSCREEN_EVIDENCE:baselineOutput})
    receipt.baseline.process=result
    const bytes=await fs.readFile(path.join(baselineOutput,'report.json'))
    receipt.baseline.reportSha256=digest(bytes)
    try {receipt.baseline.observation=classifyBaseline(JSON.parse(bytes),result.code)}
    catch(error){receipt.errors.push({kind:'baseline-not-proven',message:error.message})}
    assert.equal(await git(['diff','--name-only'],original),'','The baseline run changed tracked source')
    await save()
    // Run the repaired twenty-cycle test even if the baseline observation needs
    // investigation. The comparison still fails unless both proofs are valid.
    const patchedOutput=path.join(output,'patched')
    const patched=await command(process.execPath,['desktop/test/fullscreen-native.cjs'],root,path.join(output,'patched-original.log'),
      {...process.env,WUT_DESKTOP_EXE:'',WUT_FULLSCREEN_EVIDENCE:patchedOutput})
    receipt.patched={process:patched}
    const patchedBytes=await fs.readFile(path.join(patchedOutput,'report.json')),report=JSON.parse(patchedBytes)
    receipt.patched.reportSha256=digest(patchedBytes)
    receipt.patched.source=report.source.commit;receipt.patched.tree=report.source.tree
    assert.equal(patched.code,0,'Repaired native fullscreen run failed')
    assert.equal(report.status,'passed');assert.equal(report.completedCycles,20)
    assert.equal(report.captures.length,40)
    for(const [relative,sha256] of Object.entries(receipt.harness))assert.equal(report.source.inputs[relative],sha256)
    receipt.pendingAcceptance=report.pendingAcceptance
    assert.deepEqual(receipt.errors,[],'The unchanged original did not reproduce an accepted native failure')
    receipt.status='passed'
  } catch(error) {
    failure=error;receipt.status='failed';receipt.failure={message:error.message,stack:error.stack}
  } finally {
    // Keep the isolated original checkout until the disposable runner is torn
    // down. It is recorded for debugging and is never merged or force-removed.
    if(temporary)receipt.retainedTemporaryDirectory=temporary
    await save()
  }
  if(failure)throw failure
  console.log(JSON.stringify({status:receipt.status,baseline:receipt.baseline.observation,patchedCycles:20,report:path.join(output,'comparison.json')}))
}

module.exports={classifyBaseline}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1})
