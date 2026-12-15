import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { once } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { randomBytes, randomUUID } from 'node:crypto'
import { authority, call, open, seal, parseCode, PeerRejection } from '../peer.mjs'

const addresses = ['192.168.1.20', '192.168.1.21']
const row = { protocol: 'wut-peer-v2', scope: 'tabs', id: 'a'.repeat(64),
  token: 'b'.repeat(64), addresses: addresses.slice(0, 1), relay: false }
const frame = packet => {
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32BE(packet.length)
  return Buffer.concat([prefix, packet])
}

async function bounded(promise, milliseconds) {
  const expired = Symbol('test deadline')
  let timer
  try {
    const value = await Promise.race([promise, new Promise(resolve => {
      timer = setTimeout(() => resolve(expired), milliseconds)
    })])
    assert.notEqual(value, expired, 'The original call stayed pending past its full response budget')
    return value
  } finally { clearTimeout(timer) }
}

async function fixture(t, onRequest) {
  const sockets = new Set(), tasks = new Set(), timers = new Set(), closed = [], packets = [], endpoints = [], errors = []
  let sent = 0
  const every = (milliseconds, fn) => {
    const timer = setInterval(fn, milliseconds)
    timers.add(timer)
    return timer
  }
  const server = net.createServer(socket => {
    sockets.add(socket)
    closed.push(new Promise(resolve => socket.once('close', () => { sockets.delete(socket); resolve() })))
    socket.on('error', () => {})
    let input = Buffer.alloc(0), received = false
    socket.on('data', chunk => {
      input = Buffer.concat([input, chunk])
      if (received || input.length < 4 || input.length < input.readUInt32BE() + 4) return
      received = true
      assert.equal(input.length, input.readUInt32BE() + 4)
      const packet = input.subarray(4)
      const index = packets.push(packet) - 1
      const send = bytes => { sent += bytes.length; socket.write(bytes) }
      const drip = () => {
        const prefix = Buffer.alloc(4)
        prefix.writeUInt32BE(1024)
        send(prefix)
        const timer = every(125, () => send(Buffer.from([0])))
        socket.once('close', () => { clearInterval(timer); timers.delete(timer) })
      }
      const fragmented = (bytes, parts, interval) => {
        let part = 0
        const timer = every(interval, () => {
          send(bytes.subarray(Math.floor(bytes.length * part / parts), Math.floor(bytes.length * ++part / parts)))
          if (part === parts) { clearInterval(timer); timers.delete(timer) }
        })
        socket.once('close', () => { clearInterval(timer); timers.delete(timer) })
      }
      Promise.resolve(onRequest({ packet, index, send, drip, fragmented })).catch(error => {
        errors.push(error); socket.destroy()
      })
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const connect = net.connect
  // Map only the synthetic valid addresses to owned loopback. The production
  // validator, framing, cryptography and 1.5/3.5/20-second budgets stay active.
  net.connect = options => {
    assert.ok(addresses.includes(options.host))
    assert.equal(options.port, 49637)
    endpoints.push(options.host)
    return connect({ host: '127.0.0.1', port })
  }
  syncBuiltinESMExports()
  const invoke = (grant, body) => {
    const task = call(grant, body).then(value => ({ value }), error => ({ error }))
    tasks.add(task)
    task.then(() => tasks.delete(task))
    return task
  }
  t.after(async () => {
    try {
      for (const timer of timers) clearInterval(timer)
      const stopped = new Promise(resolve => server.close(resolve))
      for (const socket of sockets) socket.destroy()
      // Keep fixture-only routing installed while any fallback is settling.
      await Promise.all([...tasks])
      await stopped
      assert.deepEqual(errors, [])
    } finally { net.connect = connect; syncBuiltinESMExports() }
  })
  return { invoke, packets, endpoints, get sent() { return sent }, async closed() { await Promise.all(closed) } }
}

test('native peer accepts authenticated fragmented replies and retains address validation', { timeout: 8000 }, async t => {
  const transport = await fixture(t, ({ packet, fragmented }) => {
    fragmented(frame(seal(row, { ok: true, value: { owned: true } }, packet)), 30, 10)
  })
  const invalid = await transport.invoke({ ...row, addresses: ['127.0.0.1'] }, { op: 'info' })
  assert.ok(invalid.error)
  assert.equal(transport.endpoints.length, 0)
  const reply = await bounded(transport.invoke(row, { op: 'info' }), 5500)
  assert.deepEqual(reply.value, { owned: true })
  assert.equal(transport.packets.length, 1)
  await transport.closed()
})

test('silent native peer retains the existing information timeout', { timeout: 8000 }, async t => {
  const transport = await fixture(t, () => {})
  const start = performance.now()
  const reply = await bounded(transport.invoke(row, { op: 'info' }), 5500)
  assert.ok(reply.error && !(reply.error instanceof PeerRejection))
  assert.ok(performance.now() - start >= 3000)
  assert.equal(transport.packets.length, 1)
  await transport.closed()
})

test('continuously progressing information reply cannot retain a native socket', { timeout: 8000 }, async t => {
  const transport = await fixture(t, ({ drip }) => drip())
  const start = performance.now()
  const reply = await bounded(transport.invoke(row, { op: 'info' }), 5500)
  assert.ok(reply.error && !(reply.error instanceof PeerRejection))
  assert.ok(performance.now() - start >= 3000)
  assert.ok(transport.sent > 20 && transport.sent < 1028)
  await transport.closed()
})

test('command response deadline preserves the same packet on fallback without replaying input', { timeout: 28000 }, async t => {
  let effects = 0
  const host = authority({
    metrics: () => ({ name: 'Owned', unbounded: true, sessions: 1 }),
    pool: { async execute(cmd) {
      assert.equal(cmd.op, 'control')
      effects++
      return { seq: cmd.seq, results: cmd.commands.map(() => ({ ok: true })) }
    } }
  })
  const ticket = parseCode(host.issue(addresses).code)
  const pairing = seal(ticket, { at: Date.now(), body: { op: 'pair' } })
  const grant = { ...ticket, token: open(ticket, await host.processPacket(pairing), pairing).value.grant }
  const transport = await fixture(t, async ({ packet, index, send, drip }) => {
    const reply = await host.processPacket(packet)
    if (index === 0) drip() // The host applied the input, but its reply was lost.
    else send(frame(reply))
  })
  const start = performance.now()
  const reply = await bounded(transport.invoke(grant, { op: 'control', host: host.id,
    id: randomUUID(), token: randomBytes(32).toString('hex'), seq: 1, commands: [{ op: 'key', key: 'Enter' }] }), 23500)
  assert.ok(reply.error instanceof PeerRejection)
  assert.equal(reply.error.code, 'denied')
  assert.ok(performance.now() - start >= 19500)
  assert.deepEqual(transport.endpoints, addresses)
  assert.equal(transport.packets.length, 2)
  assert.deepEqual(transport.packets[0], transport.packets[1])
  assert.equal(effects, 1)
  await transport.closed()
})

test('late authenticated completion is rejected even if deadline delivery is delayed', { timeout: 8000 }, async t => {
  const transport = await fixture(t, ({ packet, fragmented }) => {
    fragmented(frame(seal(row, { ok: true, value: { owned: true, padding: 'x'.repeat(64) } }, packet)), 40, 100)
  })
  const schedule = globalThis.setTimeout
  // Simulate delayed timer dispatch, preserving the real monotonic clock and
  // ongoing TCP activity. A fully authenticated reply still arrives too late.
  globalThis.setTimeout = (fn, ms, ...args) => schedule(fn, ms === 3500 ? 6000 : ms, ...args)
  t.after(() => { globalThis.setTimeout = schedule })
  const start = performance.now()
  const reply = await bounded(transport.invoke(row, { op: 'info' }), 5500)
  assert.ok(reply.error && !(reply.error instanceof PeerRejection))
  assert.ok(performance.now() - start >= 3900)
  assert.equal(transport.packets.length, 1)
  await transport.closed()
})
