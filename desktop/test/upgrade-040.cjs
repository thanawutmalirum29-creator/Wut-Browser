'use strict'
// Disposable OS runner, one private profile and one loopback origin per package.
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const {join,resolve} = require('node:path')
const {tmpdir} = require('node:os')
const {once} = require('node:events')
const {createServer} = require('node:http')
const {randomUUID} = require('node:crypto')
const {launch} = require(resolve('desktop/test/desktop-smoke.cjs'))
const {launchPortable} = require(resolve('desktop/test/portable.cjs'))
const {silentInstaller} = require(resolve('desktop/test/installers.cjs'))
const form = process.argv[2]
const linux = process.platform==='linux'
assert.ok(linux ? ['deb','AppImage'].includes(form) : process.platform==='win32' && ['setup','portable'].includes(form))
assert.equal(process.env.GITHUB_ACTIONS,'true')
async function installer(version, variant) {
  const {createHash} = require('node:crypto')
  const {createReadStream} = require('node:fs')
  const {authenticate} = require('../updates.cjs')
  const {execFileSync} = require('node:child_process')
  const {join} = require('node:path')
  const dir = await fs.mkdtemp(join(tmpdir(), 'wut-authenticated-'))
  const url = 'https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v'+version+'/'
  const get = (file, limit) => {
    const target = join(dir, file)
    execFileSync(linux?'curl':'curl.exe', ['--proto','=https','--proto-redir','=https','--location','--fail',
      '--silent','--show-error','--retry','3','--max-time','180','--max-filesize',String(limit),'-o',target,url+file])
    return target
  }
  const receipt = JSON.parse(await fs.readFile(get('desktop-update.json',32768)))
  const file = 'wut-browser-'+version+(linux ? '.'+variant : '-'+variant+'.exe')
  const expected = authenticate(receipt,version,file)
  const target = get(file,512*1024**2)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(target)) hash.update(chunk)
  assert.equal(hash.digest('hex'),expected)
  console.log('Verified',file,expected)
  return target
}
async function run() {
  const root = await fs.mkdtemp(join(tmpdir(), 'wut-upgrade-'))
  const profile = join(root,'owned')
  const setup = form==='setup'
  const portable = form==='portable'
  const install = join(root,'install')
  const exe = join(install,'Wut Browser.exe')
  const server = createServer((req,res)=>{
    if(req.url==='/worker.js'){
      res.setHeader('Content-Type','text/javascript')
      return res.end("self.addEventListener('install',()=>self.skipWaiting())")
    }
    res.setHeader('Content-Type','text/html')
    res.end(`<!DOCTYPE html><title>Wut storage test</title><script>
      window.data = async (key, seed) => {
        const db=await new Promise((ok,no)=>{
          const req=indexedDB.open('owned',1);req.onupgradeneeded=()=>req.result.createObjectStore('saves')
          req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
        })
        const cache=await caches.open('owned')
        if(seed) {
          document.cookie='owned='+key+'; Path=/; Max-Age=86400'
          localStorage.setItem('save',key)
          await new Promise((ok,no)=>{
            const t=db.transaction('saves','readwrite')
            t.objectStore('saves').put(key,'game');t.oncomplete=ok;t.onabort=()=>no(t.error)
          })
          await cache.put('/owned',new Response(key))
          await navigator.serviceWorker.register('/worker.js');await navigator.serviceWorker.ready
        }
        const stored=await new Promise((ok,no)=>{
          const req=db.transaction('saves').objectStore('saves').get('game')
          req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
        })
        db.close()
        return [document.cookie, localStorage.getItem('save'),stored,await (await cache.match('/owned'))?.text(),(await navigator.serviceWorker.getRegistrations()).length]
      }
    </script>`)
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const urls=[base+'/one',base+'/two'], keys=urls.map(()=>randomUUID())
  let ids
  try{
    const packages = new Map()
    for(const phase of ['seed','restart','upgrade','reopen']){
      const old=phase==='seed'||phase==='restart'
      const ver=old?'0.3.9':'0.4.0'
      if (!packages.has(ver)) packages.set(ver,await installer(ver, form))
      let binary=packages.get(ver)
      if(form==='deb') {
        const exec = require('node:child_process').execFileSync
        if(phase==='seed'||phase==='upgrade') {
          assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted')
          assert.equal(process.env.GITHUB_REF,'refs/heads/verify/040-platform-upgrades')
          assert.equal(exec('dpkg-deb',['-f',binary,'Package'],{encoding:'utf8'}).trim(),'wut-browser')
          exec('sudo',['apt-get','-y','--no-install-recommends','install',binary],{stdio:'inherit',timeout:180000})
        }
        assert.equal(exec('dpkg-query',['-W','-f=${Status} ${Version}','wut-browser'],{encoding:'utf8'}),'install ok installed '+ver)
        binary='/usr/bin/wut-browser'
      } else if(form==='AppImage') {
        await fs.chmod(binary,0o700)
        // Use the official runtime's FUSE-free launch mode on the disposable VM.
        process.env.APPIMAGE_EXTRACT_AND_RUN='1'
      }
      if(setup){
        assert.equal(process.platform,'win32')
        assert.equal(process.env.GITHUB_ACTIONS,'true')
        if(phase==='seed'||phase==='upgrade')await silentInstaller(binary,['/S','/D='+install])
        binary=exe
      }
      if(portable&&phase!=='seed'){
        // Chromium can leave a stale CDP port file after a graceful exit.
        await fs.unlink(join(profile,'DevToolsActivePort')).catch(e=>{if(e.code!=='ENOENT')throw e})
      }
      const open=portable?launchPortable:launch
      const session=await open(binary,profile,portable)
      try {
        const {app,page}=session
        assert.equal(await page.locator('.top-actions .version').textContent(),ver+' · Desktop')
        if(phase==='seed'){
          for(const [i,url] of urls.entries()) {
            if(i)await page.click('#new-tab')
            await page.selectOption('#compute-source','local')
            await page.fill('#address',url);await page.press('#address','Enter')
            await page.waitForFunction(n=>document.querySelectorAll('.pane[data-status=online]').length===n,i+1)
          }
          await page.click('[data-nav=settings]');await page.selectOption('#theme','dark')
          await page.selectOption('#language','th')
        }
        await page.waitForFunction(()=>document.querySelectorAll('.pane[data-status=online]').length===2)
        const list=await page.evaluate(()=>wutDesktop.load())
        const current=list.map(t=>[t.id,t.profileId,t.sessionId,t.url])
        assert.deepEqual(list.map(t=>t.url),urls)
        assert.notEqual(list[0].profileId,list[1].profileId)
        if(!ids) ids=current
        assert.deepEqual(current,ids)
        await page.waitForFunction(()=>document.documentElement.lang==='th'&&document.documentElement.dataset.theme==='dark')
        for(const [i,url] of urls.entries()) {
          await session.track?.(url)
          const expression='data('+JSON.stringify(keys[i])+','+(phase==='seed')+')'
          const actual=session.read ? await session.read(i,expression) : await app.evaluate(({BrowserWindow},[i,expr])=>
            BrowserWindow.getAllWindows()[0].contentView.children[i].children[0].webContents.executeJavaScript(expr),[i,expression])
          assert.deepEqual(actual,['owned='+keys[i],keys[i],keys[i],keys[i],1])
        }
        console.log(JSON.stringify({phase,version:ver,form,tabs:2,profiles:2,theme:'dark',lang:'th',checked:['cookies','localStorage','indexedDB','cacheStorage','serviceWorker']}))
      } finally {await session.close()}
    }
  } finally {
    server.close()
    if (setup && await fs.stat(exe).catch(()=>false)) {
      await silentInstaller(join(install, 'Uninstall Wut Browser.exe'), ['/S', '_?=' + install])
    }
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
