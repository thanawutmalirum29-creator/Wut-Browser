import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { state } from '../../supervisor/state.cjs'
import { hostState } from '../state.mjs'
import { authority, open, parseCode, seal } from '../peer.mjs'

test('WUT2 keeps an encrypted device grant and stable tab mapping, never a control or invitation, across a worker restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wut-persistent-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const owner = state(directory)
  owner.set(true)
  const consent = owner.intent()
  const machine = join(directory, 'machine')
  const sessions = []
  let time = Date.now()
  async function restart() {
    const journal = (await hostState(machine)).peerState(consent)
    return authority({ journal, saved: await journal.load(), now: () => time,
      authorized: () => owner.intent() === consent,
      metrics: () => ({ unbounded: true, sessions: sessions.length }),
      pool: { async execute(task) {
        sessions.push(task.session)
        return { seq: task.seq, results: [{ ok: true }] }
      } } })
  }
  const first = await restart()
  const ticket = parseCode(first.issue(['192.168.1.3']).code)
  const pair = seal(ticket, { at: time, body: { op: 'pair' } })
  const grant = { ...ticket, token: open(ticket, await first.processPacket(pair), pair).value.grant }
  const base = { op:'control', id:randomUUID(), token:'1'.repeat(64), host:first.id, commands:[{ op:'key', key:'Enter' }] }
  const send = async (host, packet) => open(grant, await host.processPacket(packet), packet)
  const firstKey = seal(grant, { at: time, body: { ...base, seq: 1 } })
  assert.equal((await send(first, firstKey)).ok, true)
  const bytes = await readFile(join(machine, 'peers.bin'))
  for (const secret of [ticket.token, first.routeKey, grant.token, 'Enter']) assert.equal(bytes.includes(secret), false)
  time += 1000
  const second = await restart()
  assert.equal(first.id, second.id)
  await assert.rejects(second.processPacket(pair))
  assert.equal((await send(second, firstKey)).ok, false)
  assert.equal((await send(second, seal(grant, { at: time, body: { ...base, seq: 2 } }))).ok, true)
  assert.equal(sessions.length, 2)
  assert.equal(sessions[0], sessions[1])
  owner.set(false)
  await assert.rejects(send(second, seal(grant, { at:time, body:{ op:'info' } })))
  owner.set(true)
  await assert.rejects((await hostState(machine)).peerState(owner.intent()).load())
  owner.forgetGuests()
  assert.deepEqual(await (await hostState(machine)).peerState(consent).load(), [])
})
