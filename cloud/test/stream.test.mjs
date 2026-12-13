import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

async function videoStats(page, index = 0) {
  return page.evaluate(async index => {
    const reports = [...(await window.peers[index].getStats()).values()]
    const video = reports.find(r => r.type === 'inbound-rtp' && r.kind === 'video')
    const audio = reports.find(r => r.type === 'inbound-rtp' && r.kind === 'audio')
    return {
      width: video.frameWidth, height: video.frameHeight, frames: video.framesDecoded,
      audioEnergy: audio.totalAudioEnergy, audioPackets: audio.packetsReceived
    }
  }, index)
}

test('two independent WebRTC streams decode video, route audio and release only the selected game', { timeout: 150000 }, async t => {
  const run = await fixture()
  t.after(run.close)
  const [a, b] = await Promise.all([run.receive(0), run.receive(1, { width: 390, height: 844 })])
  await Promise.all([run.start(a), run.start(b)])
  for (const page of [a, b]) {
    await page.waitForFunction(async () => document.querySelector('video').videoWidth === 1280 &&
      [...(await window.peers[0].getStats()).values()].some(r =>
        r.type === 'inbound-rtp' && r.kind === 'audio' && r.packetsReceived > 0))
    const stats = await videoStats(page)
    assert.equal(stats.height, 720)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  }
  const before = await videoStats(b)
  await a.locator('video').tap()
  await a.waitForFunction(() => /ACK \d+ ms/.test(document.querySelector('#stats').textContent))
  await a.waitForFunction(async () => [...(await window.peers[0].getStats()).values()]
    .some(r => r.type === 'inbound-rtp' && r.kind === 'audio' && r.totalAudioEnergy > 0))
  const after = await videoStats(b)
  assert.equal(after.audioEnergy, before.audioEnergy)
  assert.ok(after.audioPackets >= before.audioPackets)
  assert.match(await b.locator('#stats').textContent(), /ACK —/)
  await a.click('#stop')
  await b.keyboard.press('Space')
  await b.waitForFunction(() => /ACK \d+ ms/.test(document.querySelector('#stats').textContent))
  await b.waitForFunction(async n => [...(await window.peers[0].getStats()).values()]
    .some(r => r.type === 'inbound-rtp' && r.kind === 'video' && r.framesDecoded > n), after.frames)
  assert.ok((await videoStats(b)).audioPackets > 0)
  await b.click('#tabs button:last-child')
  await run.start(b)
  await b.click('#tabs button:first-child')
  assert.equal(await b.evaluate(() => peers.every(p => p.connectionState === 'connected') && peers.length === 2), true)
  await b.click('#stop')
  assert.equal(await b.evaluate(() => peers[1].connectionState), 'connected')
  await b.click('#tabs button:first-child')
  await b.click('#stop')
  assert.equal(await b.locator('video').count(), 0)
  assert.equal(await b.inputValue('#key'), '')
  assert.equal(await b.evaluate(() => localStorage.length), 0)
})
