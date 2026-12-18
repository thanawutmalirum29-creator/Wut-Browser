import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { hostState } from '../state.mjs'
import { authority, open, parseCode, seal } from '../peer.mjs'
import { state } from '../../supervisor/state.cjs'

const metrics = () => ({ name: 'Owned peer fixture', unbounded: true, sessions: 1 })
const request = (row, body, at = Date.now()) => seal(row, { at, body })
const exchange = async (host, row, packet) => open(row, await host.processPacket(packet), packet)
async function pair(host) {
  const ticket = parseCode(host.issue(['192.168.1.8']).code)
  const packet = request(ticket, { op: 'pair' })
  const response = await exchange(host, ticket, packet)
  assert.equal(response.ok, true)
  return { ticket, grant: { ...ticket, token: response.value.grant } }
}

test('a reusable QR creates distinct grants, rejects repeat seeds and survives host recovery', async () => {
  let snapshot
  const revision = randomUUID(), ips = ['192.168.1.8']
  let clock = Date.now()
  const host = authority({pool:{},metrics,now:()=>clock,checkpoint:async row => {snapshot = row}})
  const invitation = await host.issueReusable(revision,ips)
  const ticket = parseCode(invitation.code)
  assert.equal(ticket.reusable,true)
  assert.equal(ticket.expires,0)
  const join = seed => exchange(host,ticket,request(ticket,{op:'pair',seed},clock))
  assert.equal((await join()).ok,false)
  clock += 86_400_000
  const [a,b] = await Promise.all([join('01'.repeat(32)),join('02'.repeat(32))])
  assert.equal(a.ok && b.ok,true)
  assert.notEqual(a.value.grant,b.value.grant)
  assert.equal((await join('01'.repeat(32))).ok,false)
  assert.equal(snapshot.devices.length,2)
  assert.equal(JSON.stringify(snapshot).includes(ticket.token),false)
  const recovered = authority({pool:{},metrics,saved:snapshot,now:()=>clock})
  for (const token of [a.value.grant,b.value.grant]) {
    const row = {id:ticket.id, token}
    assert.equal((await exchange(recovered,row,request(row,{op:'info'},clock))).ok,true)
  }
  assert.deepEqual(await recovered.issueReusable(revision,ips),invitation)
  const rotated = authority({pool:{},metrics})
  await rotated.issueReusable(randomUUID(),ips)
  await assert.rejects(rotated.processPacket(request(ticket,{op:'pair',seed:'03'.repeat(32)})))
})

test('removing A rotates the invitation without revoking B, even after restart', async () => {
  const revision = randomUUID(), ips = ['192.168.1.8']
  const revoked = []
  let saved
  const start = () => authority({pool:{revoke:id=>revoked.push(id)},metrics,saved,checkpoint:async record=>{saved=record}})
  const host = start()
  const ticket = parseCode((await host.issueReusable(revision,ips)).code)
  const join = async seed => {
    const ack = await exchange(host,ticket,request(ticket,{op:'pair',seed}))
    return {id:ticket.id,token:ack.value.grant}
  }
  const [a,b] = await Promise.all([join('01'.repeat(32)),join('02'.repeat(32))])
  const hash = value=>createHash('sha256').update(value).digest('hex')
  const device = hash(hash(a.token))
  assert.equal(await host.revoke(device),true)
  assert.equal(await host.revoke(device),false)
  assert.deepEqual(revoked,[device])
  const replacement = await host.issueReusable(revision,ips)
  assert.notEqual(parseCode(replacement.code).token,ticket.token)
  for (const current of [host,start()]) {
    assert.deepEqual(await current.issueReusable(revision,ips),replacement)
    await assert.rejects(current.processPacket(request(ticket,{op:'pair',seed:'03'.repeat(32)})))
    await assert.rejects(current.processPacket(request(a,{op:'info'})))
    assert.equal((await exchange(current,b,request(b,{op:'info'}))).ok,true)
    assert.equal(saved.devices.length,1)
  }
})

test('same-consent encrypted peer reconstruction retains grants and mutation replay without tickets or typed payloads', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wut-peer-state-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const revision = randomUUID(), directory = join(root, 'machine')
  let store = await hostState(directory)
  const sessions = new Set(), calls = []
  const pool = { async execute(cmd) {
    sessions.add(cmd.session)
    calls.push(cmd)
    return { seq: cmd.seq, results: [{ ok: true }] }
  } }
  const create = async () => authority({ pool, metrics, saved: await store.loadPeerAuthority(revision),
    checkpoint: value => store.savePeerAuthority(revision, value) })
  const first = await create()
  const { ticket, grant } = await pair(first)
  const command = { host: first.id, id: randomUUID(), token: randomBytes(32).toString('hex'),
    op: 'control', seq: 1, commands: [{ op: 'insert', text: 'owned typed value never persisted' }] }
  const packet = request(grant, command)
  assert.equal((await exchange(first, grant, packet)).ok, true)
  assert.equal(calls.length, 1)
  const saved = await store.loadPeerAuthority(revision)
  const plaintext = JSON.stringify(saved)
  for (const omitted of [ticket.token, command.commands[0].text, command.id, command.token]) {
    assert.equal(plaintext.includes(omitted), false)
  }
  const bytes = await readFile(join(directory, 'peers.bin'))
  for (const secret of [grant.token, saved.route]) assert.equal(bytes.includes(Buffer.from(secret)), false)
  await first.clear({ forget: false })
  store = await hostState(directory)
  const second = await create()
  assert.equal(second.id, first.id)
  assert.equal((await exchange(second, grant, request(grant, { op: 'info' }))).value.id, first.id)
  assert.deepEqual(await exchange(second, grant, packet), { ok: false, error: 'denied' })
  assert.equal(calls.length, 1, 'the accepted mutation is not dispatched after restoration')
  assert.equal((await exchange(second, grant, request(grant, { ...command, seq: 2 }))).ok, true)
  assert.equal(calls.length, 2)
  assert.equal(sessions.size, 1, 'the same grant and tab capability produce the same session identity')
  await assert.rejects(second.processPacket(request(ticket, { op: 'pair' })))
  await second.clear()
  assert.equal(await (await hostState(directory)).loadPeerAuthority(revision), null)
})

test('a failed peer checkpoint never dispatches a mutation or confirms an undurable new grant', async () => {
  let fail = false, calls = 0
  const host = authority({ metrics, pool: { async execute() { calls++; return { seq: 1, results: [{ ok: true }] } } },
    checkpoint: async () => { if (fail) throw Error('owned disk failure') } })
  const { grant } = await pair(host)
  fail = true
  const command = { host: host.id, id: randomUUID(), token: randomBytes(32).toString('hex'),
    op: 'control', seq: 1, commands: [{ op: 'insert', text: 'owned input' }] }
  assert.equal((await exchange(host, grant, request(grant, command))).ok, false)
  assert.equal((await exchange(host, grant, request(grant, { ...command, op: 'frame', metadataOnly: true, suspend: true }))).ok, false)
  assert.equal(calls, 0)
  const invitation = parseCode(host.issue(['192.168.1.8']).code)
  assert.equal((await exchange(host, invitation, request(invitation, { op: 'pair' }))).ok, false)
  fail = false
  assert.equal((await exchange(host, grant, request(grant, command))).ok, true)
  assert.equal(calls, 1)
  await host.clear()
})

test('peer authority is consent-bound, rejects damaged checkpoints, and cannot commit through owner revocation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wut-peer-revoke-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const owner = state(root)
  owner.set(true)
  const revision = owner.intent(), directory = join(root, 'machine')
  const store = await hostState(directory)
  let hold, release, calls = 0
  const host = authority({ metrics, authorized: () => owner.intent() === revision,
    pool: { async execute() { calls++; return { seq: 1, results: [{ ok: true }] } } },
    checkpoint: async value => {
      await store.savePeerAuthority(revision, value)
      if (hold) await new Promise(resolve => { release = resolve })
    } })
  const { grant } = await pair(host)
  const saved = await store.loadPeerAuthority(revision)
  assert.throws(() => authority({ metrics, pool: {}, saved: { ...saved, route: undefined } }))
  assert.throws(() => authority({ metrics, pool: {}, saved: { ...saved, replayVersion: 1 } }))
  const bytes = await readFile(join(directory, 'peers.bin'))
  const damaged = Buffer.from(bytes); damaged[damaged.length - 1] ^= 1
  await writeFile(join(directory, 'peers.bin'), damaged)
  await assert.rejects((await hostState(directory)).loadPeerAuthority(revision))
  await writeFile(join(directory, 'peers.bin'), bytes)
  hold = true
  const command = { host: host.id, id: randomUUID(), token: randomBytes(32).toString('hex'),
    op: 'control', seq: 1, commands: [{ op: 'insert', text: 'owned input' }] }
  const pending = exchange(host, grant, request(grant, command))
  while (!release) await new Promise(resolve => setImmediate(resolve))
  owner.set(false)
  owner.set(true)
  assert.notEqual(owner.intent(), revision)
  const stopped = host.clear()
  hold = false
  release()
  assert.equal((await pending).ok, false)
  await stopped
  assert.equal(calls, 0)
  assert.equal(await (await hostState(directory)).loadPeerAuthority(owner.intent()), null)
  await store.savePeerAuthority(revision, saved)
  assert.equal(await (await hostState(directory)).loadPeerAuthority(owner.intent()), null,
    'an old revision cannot authorize the new owner activation')
  owner.forgetGuests()
  assert.equal(await (await hostState(directory)).loadPeerAuthority(revision), null,
    'supervisor revocation removes encrypted authority left by a killed runtime')
})

test('restored frame watermarks reject suspend and resume replays without mixing device clocks', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wut-peer-frames-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const revision = randomUUID(), clock = Date.now()
  let store = await hostState(root)
  const dispatched = []
  const pool = { async execute(command) { dispatched.push(command); return { seq: 0 } } }
  const create = async () => authority({ metrics, pool, now: () => clock,
    saved: await store.loadPeerAuthority(revision), checkpoint: value => store.savePeerAuthority(revision, value) })
  const first = await create()
  const { grant: faster } = await pair(first), { grant: slower } = await pair(first)
  const body = { op: 'frame', host: first.id, id: randomUUID(), token: randomBytes(32).toString('hex') }
  const packets = [
    request(faster, { ...body, metadataOnly: true, suspend: true }, clock + 1000),
    request(faster, { ...body, metadataOnly: true, suspend: false }, clock + 1001),
    request(faster, body, clock + 1002)
  ]
  for (const packet of packets) assert.equal((await exchange(first, faster, packet)).ok, true)
  // A single device may have concurrent panes and out-of-order requests.
  // The restored cutoff must not become a strict live timestamp ordering.
  assert.equal((await exchange(first, faster, request(faster, { ...body, id: randomUUID() }, clock + 1002))).ok, true)
  assert.equal((await exchange(first, faster, request(faster, { ...body, id: randomUUID() }, clock + 950))).ok, true)
  assert.equal((await exchange(first, slower, request(slower, body, clock - 1000))).ok, true)
  assert.equal(dispatched.length, 6)
  await first.clear({ forget: false })
  store = await hostState(root)
  const second = await create()
  for (const packet of packets) {
    assert.deepEqual(await exchange(second, faster, packet), { ok: false, error: 'recovering' })
  }
  assert.equal(dispatched.length, 6, 'neither pause nor resume is repeated after encrypted reconstruction')
  assert.deepEqual(await exchange(second, slower, request(slower, body, clock - 1100)),
    { ok: false, error: 'recovering' }, 'a fresh frame after clock rollback waits without claiming expired permission')
  assert.equal((await exchange(second, slower, request(slower, { op: 'info' }))).value.id, first.id,
    'a conservative frame cutoff does not erase the device capability')
  assert.equal((await exchange(second, slower, request(slower, body, clock + 1))).ok, true,
    'one device with a faster clock cannot block another device after its own reserved range')
  assert.deepEqual(await exchange(second, faster, request(faster, body, clock + 2000)), { ok: false, error: 'recovering' },
    'the exact inclusive reservation boundary remains fenced after restart')
  assert.equal((await exchange(second, faster, request(faster, body, clock + 2001))).ok, true)
  const saved = await store.loadPeerAuthority(revision)
  assert.equal(saved.devices.reduce((n, row) => n + Object.keys(row.nonces).length, 0), 0,
    'frames do not exhaust the mutation nonce allowance')
  await second.clear()
})

test('peer recovery retains permitted clock skew and conservatively fences rolled-back frame timestamps', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wut-peer-clock-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const revision = randomUUID(), original = Date.now()
  let clock = original, store = await hostState(root)
  const pool = { async execute(command) { return { seq: command.seq ?? 0, results: [{ ok: true }] } } }
  const create = async () => authority({ metrics, pool, now: () => clock,
    saved: await store.loadPeerAuthority(revision), checkpoint: value => store.savePeerAuthority(revision, value) })
  const first = await create(), { grant } = await pair(first)
  const body = { op: 'frame', host: first.id, id: randomUUID(), token: randomBytes(32).toString('hex') }
  assert.equal((await exchange(first, grant, request(grant, body, original - 120000))).ok, true)
  assert.equal((await exchange(first, grant, request(grant, body, original))).ok, true)
  await first.clear({ forget: false })
  clock -= 1000 // A small Host clock rollback must not discard valid encrypted authority.
  store = await hostState(root)
  const second = await create()
  assert.equal(second.id, first.id)
  assert.deepEqual(await exchange(second, grant, request(grant, body, clock)), { ok: false, error: 'recovering' })
  assert.equal((await exchange(second, grant, request(grant, body, clock + 120000))).ok, true)
  await assert.rejects(second.processPacket(request(grant, body, clock + 120001)))
  assert.equal((await exchange(second, grant, request(grant, { op: 'info' }, clock))).value.id, first.id)
  const control = request(grant, { ...body, op: 'control', seq: 1, commands: [{ op: 'insert', text: 'Owned clock fixture' }] }, clock + 120000)
  assert.equal((await exchange(second, grant, control)).ok, true)
  await second.clear({ forget: false })
  clock -= 1000
  store = await hostState(root)
  const third = await create()
  assert.equal(third.id, first.id, 'a legitimate prior skew endpoint survives a small Host clock rollback')
  assert.equal((await exchange(third, grant, request(grant, { op: 'info' }, clock))).value.id, first.id)
  assert.deepEqual(await exchange(third, grant, request(grant, body, clock)), { ok: false, error: 'recovering' })
  clock += 1000
  assert.deepEqual(await exchange(third, grant, control), { ok: false, error: 'denied' },
    'the retained mutation nonce still fences the accepted command after the clock catches up')
  await third.clear()
})

test('eight panes wait for a durable frame reservation and neither synchronous nor asynchronous write failure can authorize dispatch',
  { timeout: 5000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'wut-peer-reservation-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    const revision = randomUUID(), clock = Date.now(), store = await hostState(root)
    let mode = 'write', release, checkpoints = 0, calls = 0
    function checkpoint(value) {
      checkpoints++
      if (mode === 'sync-fail') throw Error('Owned synchronous write failure')
      const held = mode
      return (async () => {
        if (held.startsWith('hold')) await new Promise(resolve => { release = resolve })
        if (held === 'hold-fail') throw Error('Owned asynchronous write failure')
        await store.savePeerAuthority(revision, value)
      })()
    }
    const pool = { async execute() { calls++; return { seq: 0 } } }
    const host = authority({ metrics, pool, now: () => clock, checkpoint })
    const { grant } = await pair(host)
    checkpoints = 0
    const panes = Array.from({ length: 8 }, (_, i) => ({ op: 'frame', host: host.id, id: randomUUID(),
      token: randomBytes(32).toString('hex'), ...(i % 2 ? { metadataOnly: true, suspend: true } : {}) }))
    mode = 'sync-fail'
    assert.equal((await exchange(host, grant, request(grant, panes[0], clock))).ok, false)
    assert.equal(calls, 0)
    assert.equal((await store.loadPeerAuthority(revision)).devices[0].frameThrough, 0)
    mode = 'hold-fail'
    let pending = panes.map(body => exchange(host, grant, request(grant, body, clock)))
    while (!release) await new Promise(resolve => setImmediate(resolve))
    assert.equal(checkpoints, 2, 'all eight panes share one attempted reservation after the synchronous failure')
    assert.equal(calls, 0)
    release(); release = null
    assert.ok((await Promise.all(pending)).every(response => response.ok === false))
    assert.equal(calls, 0)
    assert.equal((await store.loadPeerAuthority(revision)).devices[0].frameThrough, 0)
    mode = 'hold-write'
    pending = panes.map(body => exchange(host, grant, request(grant, body, clock)))
    while (!release) await new Promise(resolve => setImmediate(resolve))
    assert.equal(checkpoints, 3, 'failed in-memory reservations must be committed again')
    assert.equal(calls, 0)
    release(); release = null
    assert.ok((await Promise.all(pending)).every(response => response.ok === true))
    assert.equal(calls, 8)
    assert.equal((await store.loadPeerAuthority(revision)).devices[0].frameThrough, clock + 1000)
    mode = 'write'
    assert.ok((await Promise.all(panes.map(body => exchange(host, grant, request(grant, body, clock + 999))))).every(response => response.ok))
    assert.equal(calls, 16)
    assert.equal(checkpoints, 3, 'covered frames reuse the successful durable reservation')
    await host.clear({ forget: false })
    const restored = authority({ metrics, pool, now: () => clock, checkpoint,
      saved: await (await hostState(root)).loadPeerAuthority(revision) })
    assert.deepEqual(await exchange(restored, grant, request(grant, panes[0], clock + 1000)), { ok: false, error: 'recovering' })
    assert.equal(calls, 16)
    assert.equal((await exchange(restored, grant, request(grant, panes[0], clock + 1001))).ok, true)
    assert.equal(calls, 17)
    assert.equal(checkpoints, 4)
    await restored.clear()
  })
