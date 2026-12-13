import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const receiver = await readFile(new URL('../../app/src/main/assets/cloud/rtc.js', import.meta.url), 'utf8')
const publisher = await readFile(new URL('../publisher.js', import.meta.url), 'utf8')
const attachPeer = vm.runInNewContext(receiver + '\nattachPeer', { AbortController, setTimeout, clearTimeout })

function session() {
  const channel = Object.assign(new EventTarget(), { readyState: 'open' })
  const pc = Object.assign(new EventTarget(), { connectionState: 'connected', async setRemoteDescription() {} })
  return { pc, channel }
}
function message(channel, data) {
  channel.dispatchEvent(new MessageEvent('message', { data }))
}

test('a missing ready is recovered once on the same channel without replaying input or connecting twice', async () => {
  const s = session()
  const sent = []
  const probes = []
  let connections = 0
  const sender = {
    pc: s.pc, live: false,
    channel: { readyState: 'open', bufferedAmount: 16384, send(data) {
      sent.push(JSON.parse(data).type)
      if (sent.length !== 1) message(s.channel, data) // Lose the unsolicited marker.
    } }
  }
  const { ready, handle } = vm.runInNewContext(publisher + '\ncurrent = sender; ({ready, handle})', {
    sender, window: { connected() { connections++ } }
  })
  s.pc.setRemoteDescription = async () => ready(sender)
  s.channel.send = data => {
    probes.push(JSON.parse(data))
    handle(sender, data)
  }
  await attachPeer(s, {}, { timeout: 4000 })
  assert.deepEqual(probes, [{ type: 'ready?' }])
  handle(sender, JSON.stringify({ type: 'ready?' }))
  ready(sender)
  assert.deepEqual(sent, ['ready', 'ready'])
  assert.equal(connections, 1)
  assert.equal(s.cancel, null)
})

test('immediate ready is retained while applying the answer but the first frame is still required', async () => {
  const s = session()
  s.video = Object.assign(new EventTarget(), { videoWidth: 0, async play() {} })
  s.pc.setRemoteDescription = async () => message(s.channel, '{"type":"ready"}')
  let done = false
  const pending = attachPeer(s, {}, { timeout: 2000, waitForFrame: true }).then(() => { done = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(done, false)
  s.video.videoWidth = 1280
  s.video.dispatchEvent(new Event('resize'))
  await pending
  assert.equal(done, true)
})

test('stale and malformed markers cannot confirm a replacement, and cancellation cleans up', async () => {
  const s = session()
  const old = s.channel
  const pending = attachPeer(s, {}, { timeout: 2000 })
  await new Promise(resolve => setImmediate(resolve))
  message(old, 'invalid')
  message(old, '{"type":"usage"}')
  s.channel = session().channel
  message(old, '{"type":"ready"}')
  s.cancel()
  await assert.rejects(pending, /closed/)
  assert.equal(s.cancel, null)
})

test('an open channel without publisher confirmation cannot complete a modern handshake', async () => {
  const s = session()
  await assert.rejects(attachPeer(s, {}, { timeout: 30 }), /transport/)
  assert.equal(s.cancel, null)
})

test('a closed control channel fails promptly and a legacy peer still opens without a ready marker', async () => {
  const s = session()
  const pending = attachPeer(s, {}, { timeout: 2000 })
  s.channel.readyState = 'closed'
  s.channel.dispatchEvent(new Event('close'))
  await assert.rejects(pending, /transport/)
  const old = session()
  old.video = Object.assign(new EventTarget(), { videoWidth: 1280, async play() {} })
  await attachPeer(old, {}, { timeout: 2000, waitForFrame: true, legacy: true })
})
