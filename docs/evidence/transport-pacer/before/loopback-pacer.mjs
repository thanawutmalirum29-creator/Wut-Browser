// Test-only TCP byte pacing. Both ends are fixed to the owned loopback fixture.
// Counts are TCP payload submitted to sockets, including TLS records when used
// below HTTPS. They exclude IP/TCP headers, ACKs and retransmissions.
import assert from 'node:assert/strict'
import { createConnection, createServer } from 'node:net'
import { once } from 'node:events'
import { performance } from 'node:perf_hooks'

export async function loopbackPacer({ upstreamPort, kbps = 0 }) {
  assert.ok(Number.isInteger(upstreamPort) && upstreamPort > 0 && upstreamPort <= 65535)
  const rate = value => {
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 1000000, 'Invalid pacing rate')
    return value * 1000 / 8
  }
  let bytesPerSecond = rate(kbps), timer, stopped = false, cursor = 0, inFlight = 0
  const jobs = [], pairs = new Set()
  let counters, start
  const reset = () => {
    start = performance.now()
    counters = { read: { up:0, down:0 }, forwarded: { up:0, down:0 },
      maxQueuedBytes:0, writes:0, connections:0, errors:[] }
  }
  reset()
  const queued = () => jobs.reduce((sum, j) => sum + j.buffer.length - j.offset, 0)
  const finish = (job, error) => {
    if (job.finished) return
    job.finished = true
    const index = jobs.indexOf(job)
    if (index >= 0) jobs.splice(index, 1)
    error ? job.reject(error) : job.resolve()
  }
  function schedule() {
    if (timer || stopped) return
    const ready = jobs.filter(job => !job.busy && !job.finished)
    if (!ready.length) return
    const job = ready[cursor++ % ready.length]
    // No idle credit, initial burst or catch-up burst. One shared rate covers
    // both directions and every connection. Backpressured writes cannot reserve
    // all future turns while other sockets are ready.
    const quantum = bytesPerSecond ? Math.max(1, Math.min(16384, Math.floor(bytesPerSecond / 50))) : 65536
    const size = Math.min(quantum, job.buffer.length - job.offset)
    const delay = bytesPerSecond ? Math.ceil(size * 1000 / bytesPerSecond) : 0
    timer = setTimeout(() => {
      timer = undefined
      if (job.finished || job.target.destroyed) {
        finish(job, new Error('Owned connection closed before forwarding'))
        schedule()
        return
      }
      const part = job.buffer.subarray(job.offset, job.offset + size)
      job.offset += size
      job.busy = true
      inFlight++
      counters.forwarded[job.direction] += size
      counters.writes++
      job.target.write(part, error => {
        inFlight--
        job.busy = false
        if (error || job.offset === job.buffer.length) finish(job, error)
        schedule()
      })
      schedule()
    }, delay)
  }
  function forward(target, buffer, direction, pair) {
    return new Promise((resolve, reject) => {
      const job = { target, buffer, direction, pair, resolve, reject, offset:0, busy:false, finished:false }
      jobs.push(job)
      counters.maxQueuedBytes = Math.max(counters.maxQueuedBytes, queued())
      schedule()
    })
  }
  function abandon(pair) {
    for (const job of [...jobs]) if (job.pair === pair) finish(job, new Error('Owned connection closed'))
    pair.client.destroy()
    pair.upstream.destroy()
    pairs.delete(pair)
  }
  async function pump(source, target, direction, pair) {
    try {
      // Each direction awaits its one incoming chunk. Native stream
      // backpressure bounds further reads; no whole response is queued here.
      for await (const chunk of source) {
        counters.read[direction] += chunk.length
        await forward(target, chunk, direction, pair)
      }
      target.end()
    } catch (error) {
      if (!stopped && !source.destroyed && !target.destroyed) counters.errors.push(error.code || error.name)
      abandon(pair)
    }
  }
  const server = createServer({ allowHalfOpen:true, highWaterMark:65536 }, client => {
    if (stopped) return client.destroy()
    const upstream = createConnection({ host:'127.0.0.1', port:upstreamPort, allowHalfOpen:true,
      highWaterMark:65536 })
    const pair = { client, upstream }
    pairs.add(pair)
    counters.connections++
    for (const socket of [client, upstream]) {
      socket.setNoDelay(true)
      socket.on('error', () => abandon(pair))
      socket.on('close', () => {
        // A normal half-close is handled by pump after all queued bytes drain.
        // A fully closed endpoint cannot receive the other direction any more.
        if (socket.destroyed) abandon(pair)
      })
    }
    void pump(client, upstream, 'up', pair)
    void pump(upstream, client, 'down', pair)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    port: server.address().port,
    start(value) {
      assert.equal(jobs.length, 0, 'Start measurement only after all queued bytes drain')
      assert.equal(inFlight, 0, 'Start measurement only after all socket writes settle')
      bytesPerSecond = rate(value)
      kbps = value
      reset()
    },
    snapshot() {
      return structuredClone({ ...counters, elapsedMs:performance.now()-start, kbps,
        queuedBytes:queued(), queuedChunks:jobs.length, inFlight, activeConnections:pairs.size,
        scope:'aggregate bidirectional TCP payload; no IP/TCP headers, ACKs, retransmissions or packet-loss model' })
    },
    async stop() {
      stopped = true
      clearTimeout(timer)
      timer = undefined
      for (const pair of [...pairs]) abandon(pair)
      await new Promise(resolve => server.close(resolve))
    }
  }
}
