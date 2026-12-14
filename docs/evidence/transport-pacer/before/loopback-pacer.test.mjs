import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createConnection, createServer } from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { loopbackPacer } from './support/loopback-pacer.mjs'

const hash = value => createHash('sha256').update(value).digest('hex')
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}
async function exchange(port, data) {
  const socket = createConnection({ host:'127.0.0.1', port, allowHalfOpen:true })
  const chunks = []
  socket.end(data)
  for await (const chunk of socket) chunks.push(chunk)
  return Buffer.concat(chunks)
}

test('actual two-connection traffic shares one duplex byte budget without loss', { timeout:15000 }, async t => {
  const server = createServer(socket => socket.pipe(socket))
  const upstreamPort = await listen(server)
  const pacer = await loopbackPacer({ upstreamPort, kbps:256 })
  t.after(async () => { await pacer.stop(); await new Promise(resolve => server.close(resolve)) })
  const bodies = [Buffer.alloc(16384, 31), Buffer.alloc(16384, 47)]
  const results = await Promise.all(bodies.map(body => exchange(pacer.port, body)))
  assert.deepEqual(results.map(hash), bodies.map(hash), 'actual receiving endpoints retain every byte')
  const observed = pacer.snapshot()
  assert.deepEqual(observed.forwarded, { up:32768, down:32768 })
  assert.deepEqual(observed.read, observed.forwarded)
  assert.equal(observed.queuedBytes, 0)
  assert.equal(observed.inFlight, 0)
  assert.ok(observed.elapsedMs >= 65536 * 8 / 256, 'cannot spend a separate budget for each socket or direction')
  assert.equal(observed.connections, 2)
})

test('half-closed request drains fully before the upstream creates its response', { timeout:10000 }, async t => {
  const bodies = []
  const server = createServer({ allowHalfOpen:true }, async socket => {
    const chunks = []
    for await (const chunk of socket) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    bodies.push(body)
    socket.end(hash(body))
  })
  const upstreamPort = await listen(server)
  const pacer = await loopbackPacer({ upstreamPort, kbps:512 })
  t.after(async () => { await pacer.stop(); await new Promise(resolve => server.close(resolve)) })
  const body = Buffer.alloc(131072, 173)
  assert.equal((await exchange(pacer.port, body)).toString(), hash(body))
  assert.equal(bodies.length, 1)
  assert.equal(hash(bodies[0]), hash(body))
  assert.deepEqual(pacer.snapshot().forwarded, { up:body.length, down:64 })
})

test('closing one queued client discards its pending bytes and preserves a later connection', { timeout:10000 }, async t => {
  const sockets = new Set()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    socket.pipe(socket)
  })
  const upstreamPort = await listen(server)
  const pacer = await loopbackPacer({ upstreamPort, kbps:8 })
  t.after(async () => {
    await pacer.stop()
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  })
  const client = createConnection({ host:'127.0.0.1', port:pacer.port })
  client.on('error', () => {})
  await once(client, 'connect')
  client.write(Buffer.alloc(262144, 5))
  for (let i=0; i<100 && !pacer.snapshot().queuedBytes; i++) await delay(5)
  assert.ok(pacer.snapshot().queuedBytes > 0)
  assert.throws(() => pacer.start(128), /queued bytes|socket writes/)
  client.destroy()
  for (let i=0; i<100 && pacer.snapshot().activeConnections; i++) await delay(5)
  assert.equal(pacer.snapshot().activeConnections, 0)
  assert.equal(pacer.snapshot().queuedBytes, 0)
  assert.ok(pacer.snapshot().forwarded.up < 262144)
  assert.equal((await exchange(pacer.port, Buffer.from('fresh owned connection'))).toString(), 'fresh owned connection')
})

test('invalid rates and non-port destinations cannot create a fixture', async () => {
  await assert.rejects(loopbackPacer({ upstreamPort:0, kbps:64 }))
  await assert.rejects(loopbackPacer({ upstreamPort:443, kbps:-1 }))
  await assert.rejects(loopbackPacer({ upstreamPort:443, kbps:Infinity }))
})
