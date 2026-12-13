// Run under relay.sh (TURN/TLS with the production Chromium flags) or
// web/tests/loopback-turn.sh (the previous isolated UDP fixture).
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { browserOptions } from '../egress.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { readTurn, relayCompositor } from '../sender.mjs'

// The real egress proxy deliberately rejects private destinations. This test
// fixture can only connect to the test relay, never to a caller-selected IP.
async function loopbackProxy() {
  const server = createServer((_, res) => res.writeHead(403).end())
  server.on('connect', (request, client, head) => {
    if (request.url !== 'relay.owned.invalid:443') return client.destroy()
    const relay = connect({ host: '127.0.0.1', port: 36482 })
    const close = () => { relay.destroy(); client.destroy() }
    for (const socket of [relay, client]) socket.once('error', close).once('close', close)
    relay.once('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) relay.write(head)
      relay.pipe(client).pipe(relay)
    })
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return { origin: 'http://127.0.0.1:' + server.address().port, close: () => server.close() }
}

const home = process.env.WUT_TEST_HOME
assert.equal(process.env.WUT_TURN, home ? 'turns:relay.owned.invalid:443?transport=tcp' : 'turn:127.0.0.1:36481')
const executablePath = process.env.WUT_CHROMIUM || '/usr/bin/chromium'
let host, player, sender, proxy
try {
  if (home) proxy = await loopbackProxy()
  const options = home ? browserOptions(executablePath, home, proxy) : { executablePath, chromiumSandbox: true }
  host = await chromium.launch(options)
  player = await chromium.launch(options)
  const username = Math.floor(Date.now() / 1000 + 180) + ':wut-test'
  const credential = createHmac('sha1', process.env.WUT_TURN_SECRET).update(username).digest('base64')
  const input = { urls: [process.env.WUT_TURN], username, credential }
  if (home) await writeFile(join(home, 'turn.json'), JSON.stringify(input), { flag: 'wx', mode: 0o600 })
  const ice = home ? (await readTurn(home)).ice : input
  const receiver = await player.newPage()
  const guest = await host.newPage({ viewport: { width: 640, height: 360 } })
  const source = await host.newPage()
  await guest.setContent('<style>body{background:#1177bd}div{position:absolute;height:50px;width:50px;background:white}</style>' +
    '<div></div><script>function loop(t){document.querySelector("div").style.left=20+t%500+"px";requestAnimationFrame(loop)}requestAnimationFrame(loop)</script>')
  const cdp = await guest.context().newCDPSession(guest)
  const offer = await receiver.evaluate(async ice => {
    window.pc = new RTCPeerConnection({ iceServers: [ice], iceTransportPolicy: 'relay' })
    window.video = document.body.appendChild(document.createElement('video'))
    video.muted = true
    pc.addTransceiver('video', { direction: 'recvonly' })
    pc.ontrack = ({ track }) => { video.srcObject = new MediaStream([track]); video.play() }
    await pc.setLocalDescription(await pc.createOffer())
    if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve() }
      setTimeout(resolve, 6000)
    })
    return pc.localDescription.toJSON()
  }, ice)
  assert.ok(offer.sdp.includes(' typ relay '), 'receiver needs a relay candidate')
  sender = await relayCompositor({ state: { height: 360, fps: 15 }, cdp, source, ice, offer })
  assert.ok(sender.answer.sdp.includes(' typ relay '), 'sender needs a relay candidate')
  await receiver.evaluate(answer => pc.setRemoteDescription(answer), sender.answer)
  await receiver.waitForFunction(() => video.videoHeight === 360 && video.getVideoPlaybackQuality().totalVideoFrames > 4)
  await sender.quality({ height: 240, fps: 10 })
  await receiver.waitForFunction(() => video.videoHeight === 240)
  const pair = await receiver.evaluate(async () => {
    const stats = await pc.getStats()
    const transport = [...stats.values()].find(row => row.selectedCandidatePairId)
    const selected = stats.get(transport.selectedCandidatePairId)
    return [stats.get(selected.localCandidateId).candidateType, stats.get(selected.remoteCandidateId).candidateType]
  })
  assert.deepEqual(pair, ['relay', 'relay'])
  await sender.suspend(true)
  await sleep(1000) // let the receiver's jitter buffer drain
  const frames = () => receiver.evaluate(() => video.getVideoPlaybackQuality().totalVideoFrames)
  const settled = await frames()
  await sleep(1200)
  assert.equal(await frames(), settled)
  await sender.suspend(false)
  await receiver.waitForFunction(prior => video.videoHeight === 240 &&
    video.getVideoPlaybackQuality().totalVideoFrames > prior + 3, settled)
  console.log('Chromium loopback TURN relay decoded 360p and 240p, suspended and resumed, frames:', await frames())
} finally {
  await sender?.close()
  await Promise.allSettled([host?.close(), player?.close()])
  proxy?.close()
}
