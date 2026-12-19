// Run separately with the Playwright Firefox binary installed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { firefox } from 'playwright-core'

test('RunPod Firefox can open, tap, type, resize and send a JPEG without CDP', async t => {
  process.env.WUT_POD_BROWSER = 'firefox'
  const { checkBrowser, launchTab } = await import('../browser.mjs')
  const executablePath = firefox.executablePath()
  const profile = await mkdtemp(join(tmpdir(), 'wut-firefox-'))
  const url = 'https://owned.example.test/fixture'
  let tab, page
  t.after(async () => {
    try { await tab?.close() }
    finally { await rm(profile, { recursive:true, force:true, maxRetries:3 }) }
  })
  await checkBrowser(profile, executablePath)
  tab = await launchTab({ profile, executablePath, onFault() {}, async save() {},
    state: {url, height:360, fps:1, seq:0, profileId:randomUUID(), session:randomBytes(32).toString('hex')},
    async onPage(p) {
      page = p
      await p.route(url, r => r.fulfill({contentType:'text/html', body:
        '<title>Fixture</title><input style="position:fixed;inset:0;width:100%;height:100%">'}))
    }
  })
  const info = await tab.execute({op:'open'})
  assert.equal(info.snapshotV2, false)
  assert.equal(info.touchScroll, false)
  await tab.execute({op:'control', seq:1, commands:[
    {op:'game', type:'tap', x:0.5, y:0.5}, {op:'insert', text:'ทดสอบ'}
  ]})
  assert.equal(await page.locator('input').inputValue(), 'ทดสอบ')
  await tab.execute({op:'quality', height:480, fps:1})
  assert.equal(page.viewportSize().height, 480)
  const frame = await tab.execute({op:'frame'})
  assert.equal(Buffer.from(frame.data,'base64').readUInt16BE(), 0xffd8)
  await assert.rejects(tab.execute({op:'navigate',url:'https://127.0.0.1/'}), /invalid/)
  await tab.probe()
})
