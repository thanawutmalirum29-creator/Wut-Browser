// Browser execution and advertised interface metadata are stubbed here.
// Authority, AES, consent and loopback TCP are real; this is not a LAN-routing test.
// The separate native fixture proves actual browser profile retention.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import os from 'node:os'
import { connect } from 'node:net'
import { syncBuiltinESMExports } from 'node:module'
import { mock } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { hostState } from '../state.mjs'
import { state } from '../../supervisor/state.cjs'
const source = process.argv[2] || new URL('../peer.mjs', import.meta.url).href
mock.method(os, 'networkInterfaces', () => ({ owned: [{ address: '192.168.1.8', internal: false }] }))
syncBuiltinESMExports()
const { servePeers, open, seal, parseCode } = await import(source)
const directory = await mkdtemp(join(tmpdir(), 'wut-peer-tcp-'))
const owner = state(directory)
owner.set(true)
const revision = owner.intent(), sessions = []
const pool = { async execute(command) {
  sessions.push(command.session)
  return { seq: command.seq, results: [{ ok: true }] }
} }
const options = { owner: { store: owner, revision }, pool, report() {},
  metrics: async () => ({ name: 'Owned TCP fixture', unbounded: true, sessions: 1 }) }
let close, phase = 'initial listener'
async function call(row, body) {
  const packet = seal(row, { at: Date.now(), body })
  const response = await new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: 49637 })
    const chunks = []
    let length = 0, done = false
    const finish = (error, bytes) => {
      if (done) return
      done = true
      socket.destroy()
      if (error) reject(error)
      else resolve(bytes)
    }
    socket.setTimeout(5000, () => finish(Error('Owned TCP reply timed out')))
    socket.once('error', error => finish(error))
    socket.once('close', () => finish(Error('Peer closed without an authenticated reply')))
    socket.once('connect', () => {
      const size = Buffer.alloc(4)
      size.writeUInt32BE(packet.length)
      socket.write(Buffer.concat([size, packet]))
    })
    socket.on('data', bytes => {
      chunks.push(bytes)
      length += bytes.length
      if (length > 4 * 1024 * 1024 + 4) return finish(Error('Oversized owned reply'))
      if (length < 4) return
      const value = Buffer.concat(chunks)
      if (value.readUInt32BE() + 4 === length) finish(null, value.subarray(4))
    })
  })
  const result = open(row, response, packet)
  assert.equal(result.ok, true)
  return result.value
}
async function invite() {
  owner.write('invite-request', { nonce: randomUUID() })
  const deadline = performance.now() + 5000
  while (performance.now() < deadline) {
    const invitation = owner.read('invite')
    if (invitation) return parseCode(invitation.code)
    await delay(25)
  }
  throw Error('Owned invitation not issued')
}
try {
  const machine = join(directory, 'machine')
  close = await servePeers({ ...options, store: await hostState(machine) })
  const ticket = await invite()
  phase = 'initial pairing'
  const result = await call(ticket, { op: 'pair' })
  const grant = { ...ticket, token: result.grant }
  const command = { op: 'control', host: grant.id, id: randomUUID(), token: randomBytes(32).toString('hex'),
    seq: 1, commands: [{ op: 'insert', text: 'owned fixture input' }] }
  phase = 'initial authenticated mutation'
  await call(grant, command)
  await close({ forget: false })
  close = undefined
  close = await servePeers({ ...options, store: await hostState(machine) })
  phase = 'same-consent listener restart with original saved grant'
  assert.equal((await call(grant, { op: 'info' })).id, grant.id,
    'saved authenticated peer remains reachable after the listener is recreated')
  await call(grant, { ...command, seq: 2 })
  assert.equal(sessions.length, 2)
  assert.equal(sessions[0], sessions[1])
  owner.set(false)
  await close()
  close = undefined
  owner.set(true)
  close = await servePeers({ ...options, owner: { store: owner, revision: owner.intent() },
    store: await hostState(machine) })
  await assert.rejects(call(grant, { op: 'info' }))
  assert.notEqual((await invite()).id, grant.id)
  process.stdout.write(JSON.stringify({ sameAuthority: true, sameSession: true, ownerStopRevokes: true,
    realTcp: true, realEncryptedState: true, nativeBrowser: false, interfaceMetadataStubbed: true }) + '\n')
} catch (error) {
  console.error(JSON.stringify({ phase, error: error.message, nativeBrowser: false, interfaceMetadataStubbed: true }))
  throw error
} finally {
  owner.set(false)
  await close?.()
  await rm(directory, { recursive: true, force: true, maxRetries: 4 })
}
