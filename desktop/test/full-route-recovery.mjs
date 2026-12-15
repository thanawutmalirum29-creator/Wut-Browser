import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'

const digest = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex')

// This is a complete outage of both owned loopback routes while the actual
// Host runtime and its native game pages stay alive. It does not stand in for
// a physical Internet interruption or a Host process restart.
export async function exerciseFullRouteRecovery({app, page, frames, tabs, gateways, origins, machine, createGateway, until, output}) {
  await mkdir(dirname(output), {recursive:true})
  await mkdir(output)
  const root = join(import.meta.dirname,'..')
  const proof = {schema:1, status:'running', phase:'initial', startedAt:Date.now(),
    scope:'Actual Electron receiver and native Host; all owned gateway listeners down then restored at their original ports',
    limits:['Gateway transport and retained live Host pool; not a WUT2 authority or Host process restart',
      'Controlled loopback outage; physical Internet, phone and device acceptance remain separate'],
    source:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
    versions:await app.evaluate(() => ({electron:process.versions.electron,chrome:process.versions.chrome,node:process.versions.node})),
    files:{}, requests:[], failures:[]}
  for (const name of ['test/full-route-recovery.mjs','test/network-smoke.mjs','host/index.mjs','host/sessions.mjs',
    'app-ui/network/unified.js','app-ui/network/keyboard.js']) proof.files[name] = digest(await readFile(join(root,name)))
  const save = () => writeFile(join(output,'result.json'),JSON.stringify(proof,null,2)+'\n')
  const originalProfiles = [...tabs.keys()], remotes = [...tabs.values()]
  const routes = new Set(origins)
  const requestInfo = request => {
    const url = new URL(request.url())
    if (!routes.has(url.origin) || url.pathname !== '/v1/session') return null
    let body
    try { body = request.postDataJSON() } catch {}
    return {route:origins.indexOf(url.origin),op:body?.op,phase:proof.phase,
      ...(body?.op === 'control' ? {sequence:body.seq,commandsDigest:digest(body.commands)} : {})}
  }
  const requested = request => { const row = requestInfo(request); if (row) proof.requests.push(row) }
  const failed = request => { const row = requestInfo(request); if (row) proof.failures.push({...row,error:request.failure()?.errorText}) }
  page.on('request',requested)
  page.on('requestfailed',failed)
  const bindings = () => page.evaluate(async () => {
    const rows = await wutDesktop.loadCloudTabs()
    return Promise.all(rows.map(async row => {
      const session = await wutDesktop.readSession(row.id)
      return {id:row.id,target:row.target,launcherId:row.launcherId,url:row.url,
        host:session.host,token:session.token,opened:session.opened}
    }))
  })
  const nativeState = () => Promise.all(remotes.map(remote => remote.evaluate(() => {
    const field = document.querySelector('input')
    return {instance:window.instance,url:location.href,cookie:document.cookie,
      local:localStorage.test,session:sessionStorage.test,value:field.value,
      selection:[field.selectionStart,field.selectionEnd,field.selectionDirection],focused:document.activeElement===field}
  })))
  const states = () => Promise.all(frames.map(frame => frame.evaluate(() => window.wutTab.info().status)))
  try {
    assert.equal(frames.length,2)
    assert.equal(originalProfiles.length,2)
    // Observe both real visible receivers; no synthetic online/offline event
    // changes their state or retries on their behalf.
    await page.locator('#pane-tabs button').first().click()
    await until(async () => (await states()).every(state => state === 'Online'),'Both original receivers were not online')
    const before = await bindings(), nativeBefore = await nativeState()
    assert.equal(before.length,2)
    assert.ok(before.every(row => row.host === machine.id && row.opened))
    proof.bindingHashes = before.map(digest)
    proof.profileHashes = originalProfiles.map(digest)
    proof.nativeBeforeHashes = nativeBefore.map(digest)
    proof.phase = 'outage'
    await Promise.all(gateways.map(gateway => gateway.shutdown()))
    assert.ok(gateways.every(gateway => !gateway.listening))
    proof.listenersClosed = [true,true]
    await save()
    await until(async () => (await states()).every(state => ['Recovering','Unreachable'].includes(state)),
      'Both receivers did not observe the full route outage')
    await until(() => new Set(proof.failures.filter(row => row.phase === 'outage').map(row => row.route)).size === 2,
      'The browser did not observe failure on both owned routes')
    proof.outageStates = await states()
    assert.deepEqual(await bindings(),before,'a disconnected receiver must retain its exact session capability')
    assert.deepEqual(await nativeState(),nativeBefore,'an unreachable route must not recreate or navigate the native game')
    assert.deepEqual([...tabs.keys()],originalProfiles)
    assert.equal(proof.requests.filter(row => row.phase === 'outage' &&
      ['control','open','navigate','reload','back','forward'].includes(row.op)).length,0,
    'the outage cannot replay input/navigation or allocate a replacement')
    proof.phase = 'restore-routes'
    for (let index = 0; index < gateways.length; index++) {
      const gateway = gateways[index] = createGateway()
      gateway.listen(Number(new URL(origins[index]).port),'127.0.0.1')
      await once(gateway,'listening')
      assert.equal('http://127.0.0.1:'+gateway.address().port,origins[index])
    }
    await until(async () => {
      const directories = await Promise.all(origins.map(async origin => (await (await fetch(origin+'/v1/hosts')).json()).hosts))
      return directories.every(rows => rows.length === 1 && rows[0].id === machine.id && rows[0].status === 'Online')
    },'The original Host did not re-register on both replacement listeners')
    proof.sameHostRegisteredOnBothRoutes = true
    await until(async () => (await states()).every(state => state === 'Online'),'The original receivers did not recover automatically')
    assert.deepEqual(await bindings(),before)
    assert.deepEqual(await nativeState(),nativeBefore)
    assert.deepEqual([...tabs.keys()],originalProfiles)
    for (let index = 0; index < remotes.length; index++) assert.equal(tabs.get(originalProfiles[index]),remotes[index])
    assert.equal(proof.requests.filter(row => ['open','navigate','reload','back','forward'].includes(row.op)).length,0,
      'recovery preserves the actual pages without opening or navigating another one')
    proof.phase = 'fresh-input'
    await page.locator('#pane-tabs button').nth(1).click()
    await frames[0].evaluate(() => window.wutTab.keyboard())
    assert.equal(await frames[0].evaluate(() => WutKeyboard.target.send({op:'insert',text:'R'})),true)
    const original = nativeBefore[0], expected = original.value.slice(0,original.selection[0])+'R'+original.value.slice(original.selection[1])
    await until(async () => await remotes[0].locator('input').inputValue() === expected,
      'A new explicit post-recovery edit did not reach its original native page once')
    assert.equal(await remotes[1].locator('input').inputValue(),nativeBefore[1].value)
    const controls = proof.requests.filter(row => row.phase === 'fresh-input' && row.op === 'control')
    assert.ok(controls.length >= 1)
    assert.equal(new Set(controls.map(row => row.sequence+':'+row.commandsDigest)).size,1,
      'an acknowledgement retry may only repeat the exact numbered control')
    await frames[0].evaluate(() => WutKeyboard.hide())
    assert.deepEqual(await bindings(),before)
    proof.afterRecoveryStates = await states()
    proof.sameBindings = proof.sameProfiles = proof.sameDocumentsAndAccounts = true
    proof.freshInputExactlyOnceOnOriginalTarget = true
    proof.status = 'passed'
    proof.phase = 'complete'
  } catch (error) {
    proof.status = 'failed'
    proof.failure = {name:error.name,message:error.message}
    throw error
  } finally {
    proof.finishedAt = Date.now()
    page.off('request',requested)
    page.off('requestfailed',failed)
    await save()
  }
}
