// Run from the repository root. Compare only the serialized command array.
// No field values, clipboard contents, accounts or external sites are used.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const browser = await chromium.launch({ executablePath: chromium.executablePath() })
try {
  const keys = [...'กุ้ง', 'Space', 'Language', 'Shift', 'W', 'u', 't', 'ArrowLeft', 'ArrowRight', 'Backspace', 't', 'Enter']
  const measurements = {}
  for (const version of ['v0.1.8', 'candidate']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
    await page.setContent('<html lang="th"><body></body></html>')
    for (const file of ['editor.js', 'keyboard.js']) {
      const path = 'app/src/main/assets/cloud/' + file
      const content = version === 'candidate' ? readFileSync(path, 'utf8')
        : execFileSync('git', ['show', version + ':' + path], { encoding: 'utf8' })
      await page.addScriptTag({ content })
    }
    await page.evaluate(() => {
      window.items = []
      WutKeyboard.open({ kind: 'text', send(command) { items.push(command); return true } })
    })
    for (const key of keys) await page.locator('wut-keyboard button[aria-label="' + key + '"]').tap()
    const events = await page.evaluate(() => items)
    assert.deepEqual(events.map(c => c.text || c.key), [...'กุ้ง Wut', 'ArrowLeft', 'ArrowRight', 'Backspace', 't', 'Enter'])
    measurements[version] = { commands: events.length, jsonBytes: Buffer.byteLength(JSON.stringify(events)) }
    await page.close()
  }
  console.log(JSON.stringify({ chromium: browser.version(), measurements }))
} finally {
  await browser.close()
}
