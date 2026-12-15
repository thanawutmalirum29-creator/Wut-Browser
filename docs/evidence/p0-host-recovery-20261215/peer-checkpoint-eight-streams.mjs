import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const root = resolve(process.argv[2])
const output = resolve(process.argv[3])
const { authority, parseCode, seal, open } = await import(pathToFileURL(join(root, 'desktop/host/peer.mjs')))
const { hostState } = await import(pathToFileURL(join(root, 'desktop/host/state.mjs')))
const source = {}
for (const name of ['desktop/host/peer.mjs', 'desktop/host/state.mjs']) {
  source[name] = createHash('sha256').update(await readFile(join(root, name))).digest('hex')
}
const quantile = (values, q) => values.slice().sort((a,b) => a-b)[Math.min(values.length-1, Math.floor(q*values.length))] ?? null
const results = []
for (const nonceCount of [136, 16000]) {
  const directory = await mkdtemp(join(tmpdir(), 'wut-peer-checkpoint-bench-'))
  const revision = randomUUID(), store = await hostState(directory)
  let checkpoints = 0, estimatedEncryptedBytes = 0, frames = 0, collect = false, committedFrameThrough = 0
  const requestedAt = new Map()
  const checkpointMs = []
  const checkpoint = async value => {
    const start = performance.now()
    await store.savePeerAuthority(revision, value)
    committedFrameThrough = value?.devices[0]?.frameThrough ?? 0
    if (collect) {
      checkpointMs.push(performance.now()-start)
      checkpoints++
      estimatedEncryptedBytes += Buffer.byteLength(JSON.stringify({ revision, authority:value })) + 28
    }
  }
  const metrics = () => ({ name:'Owned storage benchmark', unbounded:true, sessions:8 })
  const pool = { async execute(command) {
    assert.equal(command.op, 'frame')
    assert.ok(committedFrameThrough >= requestedAt.get(command.session), 'dispatch must already have durable timestamp coverage')
    frames++
    return { seq:0 }
  } }
  let host = authority({ metrics, pool, checkpoint })
  const ticket = parseCode(host.issue(['192.168.1.8']).code)
  const pair = seal(ticket, { at:Date.now(), body:{ op:'pair' } })
  const paired = open(ticket, await host.processPacket(pair), pair)
  assert.equal(paired.ok, true)
  const grant = { ...ticket, token:paired.value.grant }
  const saved = await store.loadPeerAuthority(revision)
  const expiry = Date.now()+120000
  // A synthetic, valid checkpoint bounds storage cost at two nonce densities;
  // these entries are not presented as previously executed user commands.
  for (let n=0;n<nonceCount;n++) saved.devices[0].nonces[randomBytes(12).toString('hex')] = expiry
  await host.clear({ forget:false })
  await store.savePeerAuthority(revision, saved)
  host = authority({ metrics, pool, checkpoint, saved:await store.loadPeerAuthority(revision) })
  const before = await stat(join(directory, 'peers.bin'))
  const requestMs = [], scheduleLagMs = [], outcomes = []
  const start = performance.now(), maximumMs = 15000, perStreamFrames = 120, intervalMs = 1000/60
  collect = true
  try {
    await Promise.all(Array.from({length:8}, async (_, stream) => {
      const body = { op:'frame', host:host.id, id:randomUUID(), token:randomBytes(32).toString('hex') }
      const grantHandle = createHash('sha256').update(grant.token).digest('hex')
      const session = createHash('sha256').update([host.id,grantHandle,body.id,body.token].join('|')).digest('hex')
      let completed = 0
      for (let frame=0;frame<perStreamFrames;frame++) {
        const due = start+frame*intervalMs
        const wait = due-performance.now()
        if (wait>0) await delay(wait)
        if (performance.now()-start>maximumMs) break
        scheduleLagMs.push(Math.max(0,performance.now()-due))
        const value = frame%20===0 ? { ...body, metadataOnly:true, suspend:frame%40===0 } : body
        const at = Date.now()
        requestedAt.set(session, at)
        const packet = seal(grant, { at, body:value })
        const issued = performance.now()
        const response = open(grant, await host.processPacket(packet), packet)
        requestMs.push(performance.now()-issued)
        assert.equal(response.ok, true)
        completed++
      }
      outcomes.push({stream, completed})
    }))
    const elapsedMs = performance.now()-start
    collect = false
    const after = await store.loadPeerAuthority(revision)
    assert.equal(Object.keys(after.devices[0].nonces).length, nonceCount)
    assert.ok(checkpoints>0 && checkpoints<=frames)
    results.push({ nonceCount, streamCount:8, requestedFrames:960, completedFrames:frames,
      elapsedMs, completedAll:frames===960, everyDispatchHadDurableTimestampCoverage:true, framesPerSecond:frames*1000/elapsedMs,
      checkpointCount:checkpoints, fileBytesBefore:before.size,
      fileBytesAfter:(await stat(join(directory,'peers.bin'))).size,
      estimatedEncryptedBytesWritten:estimatedEncryptedBytes,
      requestMs:{p50:quantile(requestMs,.5),p95:quantile(requestMs,.95),max:Math.max(...requestMs)},
      checkpointMs:{p50:quantile(checkpointMs,.5),p95:quantile(checkpointMs,.95),max:Math.max(...checkpointMs)},
      scheduleLagMs:{p50:quantile(scheduleLagMs,.5),p95:quantile(scheduleLagMs,.95),max:Math.max(...scheduleLagMs)},
      streamOutcomes:outcomes.sort((a,b)=>a.stream-b.stream) })
  } finally {
    collect = false
    await host.clear()
    await rm(directory,{recursive:true,force:true})
  }
}
const receipt = {schema:1, at:new Date().toISOString(), source, runtime:{node:process.version,platform:process.platform,arch:process.arch},
  scope:'Short real AES-GCM, queued flush:true file writes and atomic rename. Recording browser pool; no rendering, TCP, Windows, phone or endurance claim. Synthetic nonce density is a storage stress fixture, not an executed command history. No production test criterion changed.',
  results}
await writeFile(output,JSON.stringify(receipt,null,2)+'\n')
console.log(JSON.stringify(results.map(({nonceCount,completedFrames,elapsedMs,framesPerSecond,requestMs,fileBytesAfter,scheduleLagMs})=>({nonceCount,completedFrames,elapsedMs,framesPerSecond,requestMs,fileBytesAfter,scheduleLagMs}))))
