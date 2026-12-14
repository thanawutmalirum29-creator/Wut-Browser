// Test-only TCP byte pacing. Both ends are fixed to the owned loopback fixture.
// Distinguish submitted bytes, successful local write callbacks and uncertain
// errored writes. These counters exclude IP/TCP headers, ACKs and retransmissions;
// a successful write callback is not an application acknowledgment.
import assert from 'node:assert/strict'
import { createConnection, createServer } from 'node:net'
import { once } from 'node:events'
import { performance } from 'node:perf_hooks'

export async function loopbackPacer({ upstreamPort, kbps = 0 }) {
  assert.ok(Number.isInteger(upstreamPort) && upstreamPort > 0 && upstreamPort <= 65535)
  const rate = value => {
    assert.ok(Number.isFinite(value) && (value === 0 || value >= .008) && value <= 1000000,
      'Invalid pacing rate: use zero or at least one byte per second')
    return value * 1000 / 8
  }
  let bytesPerSecond = rate(kbps), timer, timerJob, stopped = false, inFlight = 0
  const jobs = [], pairs = new Set()
  let counters, start
  const reset = () => {
    start = performance.now()
    counters = Object.fromEntries(['read', 'submitted', 'callbackCompleted', 'erroredWriteBytes',
      'pendingWriteBytes', 'discardedQueuedBytes'].map(key => [key, { up:0, down:0 }]))
    Object.assign(counters, { maxQueuedBytes:0, writes:0, newConnections:0,
      activeConnectionsAtStart:pairs.size, errors:[] })
  }
  reset()
  const queued = () => jobs.reduce((sum, j) => sum + j.buffer.length - j.offset, 0)
  const finish = (job, error) => {
    if (job.finished) return
    job.finished = true
    if (timerJob === job) {
      clearTimeout(timer)
      timer = timerJob = undefined
    }
    if (error) counters.discardedQueuedBytes[job.direction] += job.buffer.length - job.offset
    const index = jobs.indexOf(job)
    if (index >= 0) jobs.splice(index, 1)
    error ? job.reject(error) : job.resolve()
    schedule()
  }
  function schedule() {
    if (timer || stopped) return
    const index = jobs.findIndex(job => !job.busy && !job.finished)
    if (index < 0) return
    // Rotate stable job identities. Indexing a changing filtered ready list
    // can starve its middle connection while neighboring callbacks complete.
    const [job] = jobs.splice(index, 1)
    jobs.push(job)
    // No idle credit, initial burst or catch-up burst. One shared rate covers
    // both directions and every connection. Backpressured writes cannot reserve
    // all future turns while other sockets are ready.
    const quantum = bytesPerSecond ? Math.max(1, Math.min(16384, Math.floor(bytesPerSecond / 50))) : 65536
    const size = Math.min(quantum, job.buffer.length - job.offset)
    const delay = bytesPerSecond ? Math.ceil(size * 1000 / bytesPerSecond) : 0
    timerJob = job
    timer = setTimeout(() => {
      timer = timerJob = undefined
      if (job.finished || job.target.destroyed) {
        finish(job, new Error('Owned connection closed before forwarding'))
        schedule()
        return
      }
      const part = job.buffer.subarray(job.offset, job.offset + size)
      job.offset += size
      job.busy = true
      inFlight++
      counters.submitted[job.direction] += size
      counters.pendingWriteBytes[job.direction] += size
      counters.writes++
      let completed = false
      const complete = error => {
        if (completed) return
        completed = true
        inFlight--
        counters.pendingWriteBytes[job.direction] -= size
        counters[error ? 'erroredWriteBytes' : 'callbackCompleted'][job.direction] += size
        job.busy = false
        if (error || job.offset === job.buffer.length) finish(job, error)
        schedule()
      }
      try { job.target.write(part, complete) }
      catch (error) { complete(error) }
      schedule()
    }, delay)
  }
  function forward(target, buffer, direction, pair) {
    return new Promise((resolve, reject) => {
      if (stopped || target.destroyed) {
        counters.discardedQueuedBytes[direction] += buffer.length
        reject(new Error('Owned connection is unavailable'))
        return
      }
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
      // The default async iterator destroys this duplex at readable EOF on
      // Node 24. Keep its writable half alive for the independently paced reply.
      for await (const chunk of source.iterator({ destroyOnReturn:false })) {
        counters.read[direction] += chunk.length
        await forward(target, chunk, direction, pair)
      }
      target.end()
      pair.completed++
      if (pair.completed === 2) pairs.delete(pair)
    } catch (error) {
      if (!stopped && !source.destroyed && !target.destroyed && counters.errors.length < 64) {
        counters.errors.push(error.code || error.name)
      }
      abandon(pair)
    }
  }
  const server = createServer({ allowHalfOpen:true, highWaterMark:65536 }, client => {
    if (stopped) return client.destroy()
    const upstream = createConnection({ host:'127.0.0.1', port:upstreamPort, allowHalfOpen:true,
      highWaterMark:65536 })
    const pair = { client, upstream, completed:0 }
    pairs.add(pair)
    counters.newConnections++
    for (const socket of [client, upstream]) {
      socket.setNoDelay(true)
      socket.on('error', () => abandon(pair))
      socket.on('close', hadError => {
        // A normal EOF can follow the last read while its bytes are still
        // awaiting their pacing turn. Drain them before closing the peer.
        if (hadError || !socket.readableEnded) abandon(pair)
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
      clearTimeout(timer)
      timer = timerJob = undefined
      kbps = value
      reset()
    },
    snapshot() {
      const queuedByDirection = { up:0, down:0 }
      for (const job of jobs) queuedByDirection[job.direction] += job.buffer.length - job.offset
      return structuredClone({ ...counters, elapsedMs:performance.now()-start, kbps,
        queuedBytes:queued(), queuedByDirection, queuedChunks:jobs.length, inFlight, activeConnections:pairs.size,
        scope:'aggregate bidirectional TCP payload submitted to local sockets; callbacks are not endpoint ACKs; no IP/TCP headers, ACKs, retransmissions or packet-loss model; queued bytes exclude native socket/kernel buffers' })
    },
    async stop() {
      stopped = true
      clearTimeout(timer)
      timer = timerJob = undefined
      for (const pair of [...pairs]) abandon(pair)
      await new Promise(resolve => server.close(resolve))
    }
  }
}
