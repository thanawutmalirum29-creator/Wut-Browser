import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { gameInput, launchGame } from '../host.mjs'
import { config } from '../server.mjs'
import { poll } from './poll.mjs'

test('input releases held controls once on disconnect, within one game only', async () => {
  const events = []
  const makeGame = name => gameInput({
    viewportSize: () => ({ width: 1920, height: 1080 }),
    mouse: {
      move: (x, y) => events.push([name, x, y]),
      down: () => events.push([name, 'down']),
      up: () => events.push([name, 'up'])
    },
    keyboard: {
      down: key => events.push([name, key, true]),
      up: key => events.push([name, key, false])
    }
  })
  const a = makeGame('a')
  const b = makeGame('b')
  for (const game of [a, b]) {
    await game.dispatch({ id: 1, type: 'key', key: 'Space', down: true })
    await game.dispatch({ id: 2, type: 'down', x: 1, y: 1 })
    await game.dispatch({ id: 3, type: 'key', key: 'Control+W', down: true })
  }
  await a.release()
  await a.release()
  assert.deepEqual(events, [
    ['a', 'Space', true], ['a', 1919, 1079], ['a', 'down'],
    ['b', 'Space', true], ['b', 1919, 1079], ['b', 'down'],
    ['a', 'up'], ['a', 'Space', false]
  ])
  await b.release()
  assert.deepEqual(events.slice(-2), [['b', 'up'], ['b', 'Space', false]])
})

test('real sender adapts without renegotiating and recovers the same capture after loss',
  { timeout: 120000 }, async t => {
    const options = config({
      WUT_KEYS: randomBytes(32).toString('base64url'), WUT_MAX_HEIGHT: '1080', WUT_MAX_FPS: '60',
      WUT_CHROMIUM: process.env.WUT_CHROMIUM, WUT_TURN: process.env.WUT_TURN,
      WUT_TURN_SECRET: process.env.WUT_TURN_SECRET, WUT_RELAY_ONLY: process.env.WUT_RELAY_ONLY
    })
    const sandbox = process.env.WUT_TEST_NO_SANDBOX !== '1'
    const browser = await chromium.launch({ executablePath: options.executablePath, chromiumSandbox: sandbox })
    const controller = new AbortController()
    t.after(async () => { controller.abort(); await browser.close() })
    const page = await browser.newPage()
    await page.route('https://receiver.wut.invalid/', route => route.fulfill({
      contentType: 'text/html', body: '<video muted autoplay playsinline></video>'
    }))
    await page.goto('https://receiver.wut.invalid/')
    await page.addScriptTag({ path: fileURLToPath(new URL('../../app/src/main/assets/cloud/rtc.js', import.meta.url)) })
    async function offer() {
      return page.evaluate(async rtc => {
        // Late messages from the previous channel must not satisfy a new check.
        const messages = window.messages = []
        const pc = window.pc = new RTCPeerConnection(rtc)
        const controls = window.controls = pc.createDataChannel('controls')
        controls.onmessage = event => messages.push(JSON.parse(event.data))
        pc.addTransceiver('video', { direction: 'recvonly' })
        pc.ontrack = e => { if (e.track.kind === 'video') document.querySelector('video').srcObject = e.streams[0] }
        await pc.setLocalDescription(await pc.createOffer())
        if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
          const timer = setTimeout(resolve, 5500)
          pc.onicegatheringstatechange = () => {
            if (pc.iceGatheringState !== 'complete') return
            clearTimeout(timer)
            resolve()
          }
        })
        return pc.localDescription.toJSON()
      }, options.rtc())
    }
    const attach = async answer => {
      try {
        await page.evaluate(answer => attachPeer({ pc, channel: controls }, answer, { timeout: 30000 }), answer)
      } catch (error) {
        const state = await page.evaluate(() => ({ connection: pc.connectionState, ice: pc.iceConnectionState,
          gathering: pc.iceGatheringState, controls: controls.readyState, sctp: pc.sctp?.state }))
        t.diagnostic(JSON.stringify(state))
        throw error
      }
      assert.equal(await page.evaluate(() => messages.some(m => m.type === 'ready')), true)
    }
    const send = async command => page.evaluate(command => controls.send(JSON.stringify(command)), command)
    const stats = async () => page.evaluate(async () => {
      const report = [...(await pc.getStats()).values()].find(r => r.type === 'inbound-rtp' && r.kind === 'video')
      return { height: report.frameHeight, frames: report.framesDecoded, time: report.timestamp }
    })
    const audio = () => page.evaluate(async () => {
      const report = [...(await pc.getStats()).values()].find(r => r.type === 'inbound-rtp' && r.kind === 'audio')
      return { packets: report?.packetsReceived ?? 0, energy: report?.totalAudioEnergy ?? 0 }
    })
    const waitForHeight = async height => {
      await page.waitForFunction(height => document.querySelector('video').videoHeight === height, height)
      const first = await poll(stats, sample => sample.height === height, height + 'p stats')
      const last = await poll(stats, sample => sample.height === height && sample.frames > first.frames &&
        sample.time - first.time >= 1000, 'decoded frames at ' + height + 'p')
      const frames = last.frames - first.frames
      const ms = last.time - first.time
      t.diagnostic(JSON.stringify({ height, frames, ms, decodedFps: frames * 1000 / ms }))
    }
    let resume
    let connections = 0
    await attach(await launchGame({
      game: options.games.get('orbit-catch'), executablePath: options.executablePath, sandbox,
      maxHeight: options.maxHeight, maxFps: options.maxFps, rtc: options.rtc(), offer: await offer(),
      signal: controller.signal, connected: () => { connections++ }, end: () => controller.abort(),
      onResume: callback => { resume = callback }
    }))
    await waitForHeight(720)
    for (const [height, fps, bitrate] of [[144, 10, 120000], [240, 10, 350000], [360, 15, 500000], [480, 20, 750000],
      [1080, 60, 6000000], [720, 30, 3000000]]) {
      await send({ type: 'quality', height, fps, bitrate })
      await page.waitForFunction(height => messages.some(m => m.type === 'quality' && m.height === height), height)
      const applied = await page.evaluate(() => messages.filter(m => m.type === 'quality').at(-1))
      assert.ok(applied.fps > 0 && applied.fps <= fps)
      assert.equal(applied.bitrate, bitrate)
      await waitForHeight(height)
    }
    await send({ type: 'quality', height: 8000, fps: 300, bitrate: 1e9 })
    assert.equal(connections, 1)
    await assert.rejects(resume({ offer: { type: 'offer', sdp: 'bad' }, rtc: options.rtc() }))
    await send({ type: 'key', key: 'ArrowLeft', down: true, id: 1 })
    await page.waitForFunction(() => messages.some(m => m.type === 'ack' && m.id === 1))
    assert.equal(await page.evaluate(() => messages.filter(m => m.type === 'quality').length), 6)
    const custom = { type: 'quality', height: 540, fps: 5, bitrate: 320000 }
    await send({ ...custom, paused: true })
    await page.waitForFunction(() => messages.some(m => m.type === 'quality' && m.paused))
    await send(custom)
    await page.waitForFunction(() => messages.some(m => m.height === 540 && m.fps === 5 && !m.paused))
    await waitForHeight(540)
    await send({ type: 'quality', height: 720, fps: 30, bitrate: 3000000 })
    await waitForHeight(720)
    await page.evaluate(() => pc.close())
    await attach(await resume({ offer: await offer(), rtc: options.rtc() }))
    await waitForHeight(720)
    assert.equal(await page.evaluate(() => pc.remoteDescription.sdp.includes('m=audio')), false)
    // A retired client command cannot activate a media track.
    await send({ type: 'audio', enabled: true })
    await send({ type: 'tap', x: 0.5, y: 0.5, id: 2 })
    await page.waitForFunction(() => messages.some(m => m.type === 'ack' && m.id === 2))
    assert.deepEqual(await audio(), { packets: 0, energy: 0 })
    assert.equal(await page.evaluate(() => pc.getReceivers().some(r => r.track.kind === 'audio')), false)
    assert.equal(await page.evaluate(() => messages.some(m => m.type === 'audio')), false)
    assert.equal(controller.signal.aborted, false)
    assert.equal(connections, 2)
  })
