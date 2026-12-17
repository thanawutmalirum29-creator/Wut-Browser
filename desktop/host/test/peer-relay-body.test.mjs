import { test } from 'node:test'
import assert from 'node:assert/strict'
import { call, open, seal, PeerRejection } from '../peer.mjs'

const limit = 4 * 1024 * 1024
const chunkSize = 64 * 1024
const relay = 'https://owned-relay.invalid'
const row = { protocol: 'wut-peer-v2', scope: 'tabs', id: 'a'.repeat(64),
  token: 'b'.repeat(64), addresses: [], relay: true }

// Native Response/ReadableStream bodies exercise allocation and cleanup. Only
// fetch transport is replaced; these tests do not claim TLS/network qualification.
async function withRelay(response, verify) {
  const previous = globalThis.fetch, requests = []
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return response(Buffer.from(options.body))
  }
  try { await verify(() => call(row, { op: 'info' }, relay)) }
  finally {
    globalThis.fetch = previous
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, relay + '/route/' + row.id)
    assert.equal(requests[0].options.method, 'POST')
    assert.equal(new Headers(requests[0].options.headers).get('content-type'), 'application/octet-stream')
    assert.equal(requests[0].options.redirect, 'error')
    assert.ok(requests[0].options.signal instanceof AbortSignal)
  }
}

function bodyStream(bytes, { chunk = chunkSize, cancel } = {}) {
  const state = { emitted: 0, cancelled: 0, closed: false }
  const body = new ReadableStream({
    pull(controller) {
      if (state.emitted === bytes.length) { state.closed = true; controller.close(); return }
      const end = Math.min(state.emitted + chunk, bytes.length)
      controller.enqueue(bytes.subarray(state.emitted, end))
      state.emitted = end
    },
    cancel(reason) { state.cancelled++; return cancel?.(reason) }
  }, { highWaterMark: 0 })
  return { body, state }
}

function oversizedStream(cancel) {
  // A safety ceiling keeps the unfixed arrayBuffer consumer from allocating
  // indefinitely. The fixed reader must stop halfway through, before EOF.
  const ceiling = 2 * limit
  const state = { emitted: 0, cancelled: 0, closed: false }
  const body = new ReadableStream({
    pull(controller) {
      if (state.emitted === ceiling) { state.closed = true; controller.close(); return }
      state.emitted += chunkSize
      controller.enqueue(new Uint8Array(chunkSize))
    },
    cancel(reason) { state.cancelled++; return cancel?.(reason) }
  }, { highWaterMark: 0 })
  return { body, state }
}

const ordinaryFailure = error => error instanceof Error && !(error instanceof PeerRejection)

async function rejectsOversize(t, headers) {
  const fixture = oversizedStream()
  await withRelay(() => new Response(fixture.body, { headers }), async invoke => {
    await assert.rejects(invoke(), ordinaryFailure)
  })
  t.diagnostic(JSON.stringify(fixture.state))
  assert.equal(fixture.state.emitted, limit + chunkSize)
  assert.equal(fixture.state.cancelled, 1)
  assert.equal(fixture.state.closed, false)
  assert.equal(fixture.body.locked, false)
}

test('relay accepts a fragmented authenticated response without Content-Length', async () => {
  let fixture
  await withRelay(packet => {
    assert.equal(open(row, packet).body.op, 'info')
    fixture = bodyStream(seal(row, { ok: true, value: { owned: true } }, packet), { chunk: 11 })
    return new Response(fixture.body)
  }, async invoke => { assert.deepEqual(await invoke(), { owned: true }) })
  assert.equal(fixture.state.closed, true)
  assert.equal(fixture.state.cancelled, 0)
})

test('relay accepts an authenticated response exactly at the four MiB boundary', async () => {
  let fixture, paddingLength
  await withRelay(packet => {
    const overhead = seal(row, { ok: true, value: { padding: '' } }, packet).length
    paddingLength = limit - overhead
    const bytes = seal(row, { ok: true, value: { padding: 'x'.repeat(paddingLength) } }, packet)
    assert.equal(bytes.length, limit)
    fixture = bodyStream(bytes)
    return new Response(fixture.body, { headers: { 'content-length': String(limit) } })
  }, async invoke => { assert.equal((await invoke()).padding.length, paddingLength) })
  assert.equal(fixture.state.emitted, limit)
  assert.equal(fixture.state.closed, true)
})

test('relay cancels a continuously oversized body with no declared length', async t => {
  await rejectsOversize(t, {})
})

test('relay counts actual bytes despite a dishonest small declared length', async t => {
  await rejectsOversize(t, { 'content-length': '1' })
})

test('relay cancels unconsumed bodies rejected by status or declared length', async () => {
  for (const options of [
    { headers: { 'content-length': String(limit + 1) } },
    { headers: { 'content-length': 'invalid' } },
    { status: 503 }
  ]) {
    const fixture = bodyStream(Buffer.from('{"ok":false,"error":"recovering"}'))
    await withRelay(() => new Response(fixture.body, options), async invoke => {
      await assert.rejects(invoke(), ordinaryFailure)
    })
    assert.equal(fixture.state.emitted, 0)
    assert.equal(fixture.state.cancelled, 1)
    assert.equal(fixture.body.locked, false)
  }
})

test('relay overflow rejection does not wait for a stuck cancellation promise', { timeout: 5000 }, async t => {
  const fixture = oversizedStream(() => new Promise(() => {}))
  await withRelay(() => new Response(fixture.body), async invoke => {
    let timer
    try {
      const result = await Promise.race([
        invoke().then(value => ({ value }), error => ({ error })),
        new Promise(resolve => { timer = setTimeout(() => resolve({ deadline: true }), 1500) })
      ])
      assert.equal(result.deadline, undefined, 'Cleanup must not delay the overflow rejection')
      assert.ok(ordinaryFailure(result.error))
    } finally { clearTimeout(timer) }
  })
  t.diagnostic(JSON.stringify(fixture.state))
  assert.equal(fixture.state.emitted, limit + chunkSize)
  assert.equal(fixture.state.cancelled, 1)
  assert.equal(fixture.body.locked, false)
})

test('relay preserves the original read error when cancellation and release fail', async () => {
  const original = Error('owned stream read failure')
  const body = new ReadableStream({ pull(controller) { controller.error(original) } }, { highWaterMark: 0 })
  const acquire = body.getReader.bind(body)
  let cancellations = 0, releases = 0
  // Fault injection wraps cleanup only; the read and underlying stream remain native.
  body.getReader = () => {
    const reader = acquire()
    return {
      read: () => reader.read(),
      cancel() {
        cancellations++
        reader.cancel().catch(() => {})
        throw Error('owned cancellation failure')
      },
      releaseLock() { releases++; reader.releaseLock(); throw Error('owned release failure') }
    }
  }
  await withRelay(() => new Response(body), async invoke => {
    await assert.rejects(invoke(), error => error === original)
  })
  assert.equal(cancellations, 1)
  assert.equal(releases, 1)
  assert.equal(body.locked, false)
})

test('relay recovery rejection requires authentication against the exact request', async () => {
  for (const kind of ['plaintext', 'wrong-request', 'authenticated']) {
    await withRelay(packet => {
      const value = { ok: false, error: 'recovering' }
      const other = seal(row, { at: Date.now(), body: { op: 'info' } })
      const bytes = kind === 'plaintext' ? Buffer.from(JSON.stringify(value))
        : seal(row, value, kind === 'wrong-request' ? other : packet)
      return new Response(bodyStream(bytes, { chunk: 7 }).body)
    }, async invoke => {
      await assert.rejects(invoke(), kind === 'authenticated'
        ? error => error instanceof PeerRejection && error.code === 'recovering'
        : ordinaryFailure)
    })
  }
})
