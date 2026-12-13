'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {randomUUID, randomBytes} = require('node:crypto')
const {createVault} = require('../vault.cjs')

test('unavailable system keyring keeps capabilities in memory and isolates identity', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wut-vault-'))
  t.after(() => fs.rmSync(directory, {recursive:true, force:true}))
  const basic = {isEncryptionAvailable:() => true, getSelectedStorageBackend:() => 'basic_text'}
  const vault = createVault(directory, basic, 'linux')
  const row = {id:randomUUID(), launcherId:'main', target:'auto', url:'https://example.org/'}
  const other = {...row, id:randomUUID()}
  const session = {host:'alpha', requested:'auto', token:randomBytes(32).toString('hex'), opened:true}
  assert.equal(vault.saveCloudTabs([row, other]), false)
  assert.equal(vault.saveSession(row.id, session), false)
  assert.deepEqual(vault.loadCloudTabs(), [row])
  assert.deepEqual(vault.readSession(row.id), session)
  assert.equal(vault.readSession(other.id), null)
  assert.throws(() => vault.saveSession(other.id, session))
  assert.throws(() => vault.saveSession(row.id, {...session,host:'beta'}))
  assert.throws(() => vault.saveSession(row.id, {...session,opened:false}))
  assert.throws(() => vault.saveCloudTabs([{...row,launcherId:randomUUID()}]))
  assert.deepEqual(fs.readdirSync(directory), [])
  vault.saveCloudTabs([other])
  assert.equal(vault.readSession(row.id), null)
})

test('legacy vault upgrades on write, authenticates all rows and leaves damaged or locked data untouched', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wut-vault-'))
  t.after(() => fs.rmSync(directory, {recursive:true, force:true}))
  const file = path.join(directory, 'cloud-tabs.enc')
  // Exercise the envelope with a reversible test codec. network-smoke.mjs
  // exercises safeStorage itself when a secure OS store is available.
  const storage = {isEncryptionAvailable:() => true, getSelectedStorageBackend:() => 'gnome_libsecret',
    encryptString:text => Buffer.from(text).reverse(), decryptString:bytes => Buffer.from(bytes).reverse().toString()}
  const row = {id:randomUUID(), launcherId:'main', target:'auto', url:'https://example.org/'}
  const session = {host:'alpha', requested:'auto', token:randomBytes(32).toString('hex'), opened:true, height:360, fps:1}
  const legacy = storage.encryptString(JSON.stringify({version:1, rows:[{...row,session}]}))
  fs.writeFileSync(file, legacy)
  const vault = createVault(directory, storage, 'linux')
  assert.deepEqual(vault.readSession(row.id), session)
  assert.deepEqual(fs.readFileSync(file), legacy)
  assert.equal(vault.saveCloudTabs([row]), true)
  const saved = fs.readFileSync(file)
  assert.ok(!saved.equals(legacy) && !saved.includes(session.token) && !saved.includes(row.url))
  const restored = createVault(directory, storage, 'linux')
  assert.deepEqual(restored.readSession(row.id), session)
  assert.equal(restored.saveSession(row.id, null), true)
  assert.deepEqual(createVault(directory, storage, 'linux').loadCloudTabs(), [])
  saved[saved.length - 10] ^= 1
  fs.writeFileSync(file, saved)
  const damaged = createVault(directory, storage, 'linux')
  assert.deepEqual(damaged.loadCloudTabs(), [])
  assert.equal(damaged.saveCloudTabs([]), false)
  assert.deepEqual(fs.readFileSync(file), saved)
})
