import {frozenBuild,staticOrigin,engines} from './local-runtime-support.mjs'
import {webTools} from './helpers/web-tools.mjs'
import {strict as assert} from 'node:assert'
import {mkdir,mkdtemp} from 'node:fs/promises'
import {resolve} from 'node:path'
const out = resolve('test-results/strict-ui')
await mkdir(out,{recursive:true})
const app = await staticOrigin(await frozenBuild(resolve('dist'),await mkdtemp(out+'/frozen-')))
try {
  for (const [name,engine] of Object.entries(engines)) {
    const browser = await engine.launch({executablePath:engine.executablePath()})
    try {
      const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
      page.setDefaultTimeout(8000)
      const errors = []
      page.on('pageerror',e=>errors.push(String(e)))
      await page.goto(app.origin)
      await webTools(page)
      for (const lang of ['th','en']) {
        await page.click('[data-nav=settings]')
        await page.selectOption('#language', lang)
        await page.waitForFunction(l=>document.documentElement.lang===l,lang)
        await page.click('#open-isolation')
        await page.waitForSelector('.isolation-view [data-status=Unsupported]')
        assert.match(await page.innerText('#sub-title'),lang==='th' ? /การแยกโปรไฟล์/ : /Profile Isolation/)
        const dimensions = await page.locator('#sub-panel').evaluate(p=>[p.scrollWidth,p.clientWidth])
        assert.ok(dimensions[0]<=dimensions[1]+1,JSON.stringify(dimensions))
        await page.screenshot({path:out+'/'+name+'-'+lang+'.png'})
        await page.click('#isolation-test')
        assert.match(await page.innerText('#isolation-result'),/localStorage Shared/)
        assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('wut.check.'))),false)
        await page.click('#sub-panel form button:last-child')
        await page.click('#open-menu')
        await page.click('[data-menu=privacy]')
        assert.match(await page.innerText('#isolation-result'),/localStorage Shared/)
        await page.click('#sub-panel form button:last-child')
        await page.click('[data-nav=home]')
        console.log(name,lang,'ownership warning, bounds, positive sharing and cleanup checked')
      }
      assert.deepEqual(errors,[])
    } finally {await browser.close()}
  }
} finally {await app.stop()}
