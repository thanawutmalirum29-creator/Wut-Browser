// Invoked by startup-retention.test.mjs: real Chromium, TCP, AES and owner state.
// The owned HTTPS document is fulfilled before browser egress; no real account is used.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { connect } from 'node:net'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { state } from '../../supervisor/state.cjs'
import { startHost } from '../index.mjs'
import { hostState } from '../state.mjs'
import { call, open, parseCode, seal } from '../peer.mjs'

const directory = await mkdtemp(join(tmpdir(), 'wut-peer-restart-'))
const owner = state(directory)
owner.set(true)
const revision = owner.intent()
owner.write('last-owner-consent', revision)
const machine = join(directory, 'machine')
const networkFile = join(directory, 'network.json')
await writeFile(networkFile, '{}')
const url = 'https://owned-peer-recovery.example.test/game'
const pages = new Map()
const profiles = []
let stop
const options = {
  directory: machine, networkFile, owner: { store: owner, revision }, report() {},
  onPage: async (page, profile) => {
    profiles.push(profile)
    pages.set(profile, page)
    await page.route(url, route => route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><title>Owned WUT2 restart fixture</title><input autofocus>' }))
  }
}
async function until(read, milliseconds = 10000) {
  const deadline = performance.now() + milliseconds
  do {
    const value = await read()
    if (value) return value
    await delay(50)
  } while (performance.now() < deadline)
  throw Error('Fixture observation timed out')
}
function exchange(address, packet) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: address, port: 49637 })
    const timer = setTimeout(() => socket.destroy(Error('Fixture exchange timed out')), 25000)
    const chunks = []
    let received = 0, done = false
    const finish = (error, value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      socket.destroy()
      if (error) reject(error)
      else resolve(value)
    }
    socket.once('connect', () => {
      const size = Buffer.alloc(4)
      size.writeUInt32BE(packet.length)
      socket.write(Buffer.concat([size, packet]))
    })
    socket.on('error', error => finish(error))
    socket.on('close', () => finish(Error('Peer closed without an authenticated reply')))
    socket.on('data', bytes => {
      received += bytes.length
      if (received > 4 * 1024 * 1024 + 4) return finish(Error('Oversized fixture reply'))
      chunks.push(bytes)
      if (received < 4) return
      const value = Buffer.concat(chunks)
      const size = value.readUInt32BE()
      if (received === size + 4) finish(null, value.subarray(4))
    })
  })
}
try {
  stop = await startHost({ ...options, signal: new AbortController().signal })
  owner.write('invite-request', { nonce: randomUUID() })
  const invitation = await until(() => owner.read('invite'))
  const ticket = parseCode(invitation.code)
  const paired = await call(ticket, { op: 'pair' })
  const grant = { ...ticket, token: paired.grant }
  const session = { host: grant.id, id: randomUUID(), token: randomBytes(32).toString('hex') }
  await call(grant, { ...session, op: 'open', url, height: 360, fps: 1 })
  assert.equal(profiles.length, 1)
  const profile = profiles[0], firstPage = pages.get(profile)
  const record = (await (await hostState(machine)).load())[0]
  const marker = 'owned-peer-' + randomUUID()
  await firstPage.evaluate(async marker => {
    localStorage.retained = marker
    document.cookie = 'retained=' + marker + '; Secure; Max-Age=300; SameSite=Strict'
    await (await caches.open('retained')).put('/marker', new Response(marker))
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('retained', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('markers')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('markers', 'readwrite')
        tx.objectStore('markers').put(marker, 'value')
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    })
  }, marker)
  const body = { ...session, op: 'control', seq: 1, commands: [{ op: 'insert', text: 'one owned edit' }] }
  const packet = seal(grant, { at: Date.now(), body })
  assert.equal(open(grant, await exchange(grant.addresses[0], packet), packet).ok, true)
  assert.equal(await firstPage.locator('input').inputValue(), 'one owned edit')
  await stop({ forget: false })
  stop = undefined
  assert.equal(owner.intent(), revision)
  assert.equal((await readFile(join(machine, 'tabs.bin'))).includes(Buffer.from(url)), false)
  stop = await startHost({ ...options, signal: new AbortController().signal })
  const live = await call(grant, { op: 'info' })
  assert.equal(live.id, grant.id, 'same consent preserves the authenticated WUT2 authority')
  assert.equal(live.sessions, 1)
  const page = await until(() => pages.get(profile) !== firstPage && pages.get(profile))
  await page.waitForURL(url, { waitUntil: 'domcontentloaded', timeout: 15000 })
  const restored = (await (await hostState(machine)).load())[0]
  assert.equal(restored.session, record.session)
  assert.equal(restored.profileId, record.profileId)
  assert.equal(restored.tabId, record.tabId)
  const stores = await page.evaluate(async () => ({
    local: localStorage.retained,
    cookie: document.cookie.split('; ').find(row => row.startsWith('retained='))?.slice(9),
    cache: await (await (await caches.open('retained')).match('/marker')).text(),
    indexed: await new Promise((resolve, reject) => {
      const request = indexedDB.open('retained', 1)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result, read = db.transaction('markers').objectStore('markers').get('value')
        read.onsuccess = () => { db.close(); resolve(read.result) }
        read.onerror = () => { db.close(); reject(read.error) }
      }
    })
  }))
  assert.deepEqual(stores, { local: marker, cookie: marker, cache: marker, indexed: marker })
  const replay = open(grant, await exchange(grant.addresses[0], packet), packet)
  assert.deepEqual(replay, { ok: false, error: 'denied' }, 'accepted pre-restart mutations remain single use')
  assert.equal(await page.locator('input').inputValue(), '')
  const frame = await call(grant, { ...session, op: 'frame' })
  assert.equal(frame.seq, 1)
  assert.ok(frame.data)
  await call(grant, { ...session, op: 'control', seq: 2, commands: [{ op: 'insert', text: 'fresh owned edit' }] })
  assert.equal(await page.locator('input').inputValue(), 'fresh owned edit')
  assert.equal(profiles.length, 2, 'one profile is restored once; no extra tab is allocated')
  owner.set(false)
  await stop()
  stop = undefined
  assert.deepEqual(await (await hostState(machine)).load(), [])
  owner.set(true)
  const next = owner.intent()
  assert.notEqual(next, revision)
  stop = await startHost({ ...options, owner: { store: owner, revision: next }, signal: new AbortController().signal })
  await assert.rejects(call(grant, { op: 'info' }))
  owner.write('invite-request', { nonce: randomUUID() })
  const fresh = parseCode((await until(() => owner.read('invite'))).code)
  assert.notEqual(fresh.id, grant.id, 'explicit owner stop revokes the prior authority')
  assert.equal(profiles.length, 2, 'revoked guest profiles are never restored')
  process.stdout.write(JSON.stringify({ sameAuthority: true, sameProfile: true, retainedSessions: 1,
    replayRejected: true, revokedAfterStop: true, realChromium: true, realTcp: true,
    physicalWindowsAndroidNetwork: false }) + '\n')
} finally {
  owner.set(false)
  await stop?.()
  await rm(directory, { recursive: true, force: true, maxRetries: 4 })
}
