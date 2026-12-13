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
  assert.throws(() => vault.saveCloudTabs([{...row,launcherId:randomUUID()}]))
  assert.deepEqual(fs.readdirSync(directory), [])
  vault.saveCloudTabs([other])
  assert.equal(vault.readSession(row.id), null)
})
