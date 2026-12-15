import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { poll } from './poll.mjs'

async function videoStats(page, index = 0) {
  return page.evaluate(async index => {
    const reports = [...(await window.peers[index].getStats()).values()]
    const video = reports.find(r => r.type === 'inbound-rtp' && r.kind === 'video')
    const audio = reports.find(r => r.type === 'inbound-rtp' && r.kind === 'audio')
    return {
      width: video.frameWidth, height: video.frameHeight, frames: video.framesDecoded,
      audioPackets: audio?.packetsReceived,
      audioEnergy: audio?.totalAudioEnergy,
      audioTrack: window.peers[index].getReceivers().some(r => r.track.kind === 'audio'),
      audioOffered: window.peers[index].localDescription.sdp.includes('m=audio ')
    }
  }, index)
}

test('all sessions negotiate video only, and stops are independent', { timeout: 150000 }, async t => {
  const run = await fixture()
  t.after(run.close)
  const [a, b] = await Promise.all([run.receive(0), run.receive(1, { width: 390, height: 844 })])
  for (const page of [a, b]) assert.equal(await page.locator('#withAudio,#poolAudio,#sound,#mix').count(), 0)
  await Promise.all([run.start(a), run.start(b)])
  for (const page of [a, b]) {
    await page.waitForFunction(() => document.querySelector('video').videoWidth === 1280)
    const stats = await videoStats(page)
    assert.equal(stats.height, 720)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  }
  await a.locator('video').tap()
  await a.waitForFunction(() => /ACK \d+ ms/.test(document.querySelector('#stats').textContent))
  const tapped = await videoStats(a)
  assert.equal(tapped.audioOffered, false)
  assert.equal(tapped.audioTrack, false)
  assert.equal(tapped.audioPackets, undefined)
  assert.equal(tapped.audioEnergy, undefined)
  const after = await videoStats(b)
  assert.equal(after.audioOffered, false)
  assert.equal(after.audioTrack, false)
  assert.equal(after.audioPackets, undefined)
  assert.match(await b.locator('#stats').textContent(), /ACK —/)
  await a.click('#stop')
  await b.keyboard.press('Space')
  await b.waitForFunction(() => /ACK \d+ ms/.test(document.querySelector('#stats').textContent))
  await poll(() => videoStats(b), sample => sample.frames > after.frames, 'frames after peer stop')
  assert.equal((await videoStats(b)).audioPackets, undefined)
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
