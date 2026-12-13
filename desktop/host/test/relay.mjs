// Run under web/tests/loopback-turn.sh. Test-only UDP loopback ICE settings
// cannot be selected by a deployment or any public player operation.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { chromium } from 'playwright-core'
import { relayCompositor } from '../sender.mjs'

assert.equal(process.env.WUT_TURN, 'turn:127.0.0.1:36481')
const username = Math.floor(Date.now() / 1000 + 60) + ':wut-test'
const credential = createHmac('sha1', process.env.WUT_TURN_SECRET).update(username).digest('base64')
const ice = { urls: [process.env.WUT_TURN], username, credential }
const processOptions = { executablePath: process.env.WUT_CHROMIUM || '/usr/bin/chromium', chromiumSandbox: true }
const host = await chromium.launch(processOptions)
let player, sender
try {
  player = await chromium.launch(processOptions)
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
      setTimeout(resolve, 3000)
    })
    return pc.localDescription.toJSON()
  }, ice)
  assert.match(offer.sdp, / typ relay /)
  sender = await relayCompositor({ state: { height: 360, fps: 15 }, cdp, source, ice, offer })
  assert.match(sender.answer.sdp, / typ relay /)
  await receiver.evaluate(answer => pc.setRemoteDescription(answer), sender.answer)
  await receiver.waitForFunction(() => video.videoHeight === 360 && video.getVideoPlaybackQuality().totalVideoFrames > 4)
  await sender.quality({ height: 240, fps: 10 })
  await receiver.waitForFunction(() => video.videoHeight === 240)
  const frames = await receiver.evaluate(() => video.getVideoPlaybackQuality().totalVideoFrames)
  console.log('Chromium loopback TURN relay decoded 360p and 240p on the same source, frames:', frames)
} finally {
  await sender?.close()
  await Promise.all([host.close(), player?.close()])
}
