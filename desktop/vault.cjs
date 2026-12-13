'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {createCipheriv, createDecipheriv, randomBytes} = require('node:crypto')
const {uuid, site} = require('./tabs.cjs')
const prefix = Buffer.from('wut-cloud-v2\n')
const host = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
function tab(value) {
  const {id, launcherId, target, url} = value
  if (!uuid(id) || !(launcherId === 'main' || uuid(launcherId)) || !host(target) ||
      !site(url).startsWith('https:')) throw Error('Invalid cloud tab')
  return {id, launcherId, target, url}
}
function validate(row, session) {
  if (!row || !session || !host(session.host) || session.requested !== row.target ||
      (row.target !== 'auto' && row.target !== session.host) ||
      typeof session.token !== 'string' || !/^[a-f0-9]{64}$/.test(session.token) ||
      typeof session.opened !== 'boolean' ||
      (session.height !== undefined && ![144, 240, 360, 480, 720, 1080].includes(session.height)) ||
      (session.fps !== undefined && ![1, 5, 10, 15, 20, 24, 30, 60].includes(session.fps))) {
    throw Error('Cloud session does not match its tab')
  }
}

// safeStorage may use an unauthenticated cipher on Linux. Protect a random
// per-save key with the OS store and authenticate the complete session map.
function seal(storage, data) {
  const key = randomBytes(32)
  const nonce = randomBytes(12)
  const wrapped = storage.encryptString(key.toString('hex'))
  const size = Buffer.alloc(4)
  size.writeUInt32BE(wrapped.length)
  const header = Buffer.concat([prefix, size, wrapped])
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(header)
  const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()])
  return Buffer.concat([header, nonce, cipher.getAuthTag(), body])
}
function unseal(storage, bytes) {
  if (!bytes.subarray(0, prefix.length).equals(prefix)) {
    // Existing encrypted 0.1.7 vaults upgrade only on a successful save.
    return JSON.parse(storage.decryptString(bytes))
  }
  const offset = prefix.length + 4
  const end = offset + bytes.readUInt32BE(prefix.length)
  if (end + 28 >= bytes.length) throw Error('Invalid session vault')
  const key = Buffer.from(storage.decryptString(bytes.subarray(offset, end)), 'hex')
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(end, end + 12))
  decipher.setAAD(bytes.subarray(0, end))
  decipher.setAuthTag(bytes.subarray(end + 12, end + 28))
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(end + 28)), decipher.final()]))
}

// Linux basic_text uses a known fixed key. Never write cloud capabilities to
// disk without the OS credential store, or replace a locked store on startup.
function createVault(directory, storage, platform = process.platform) {
  const file = path.join(directory, 'cloud-tabs.enc')
  let tabs = new Map()
  const sessions = new Map()
  let writable = false
  const unlocked = () => storage.isEncryptionAvailable() && (platform !== 'linux' ||
    ['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(storage.getSelectedStorageBackend()))
  try {
    writable = unlocked()
    if (writable && fs.existsSync(file)) {
      const data = unseal(storage, fs.readFileSync(file))
      if (data.version !== 1 || !Array.isArray(data.rows)) throw Error('Unsupported session vault')
      const tokens = new Set()
      for (const item of data.rows) {
        const record = tab(item)
        validate(record, item.session)
        if (tabs.has(record.id) || tokens.has(item.session.token)) throw Error('Duplicate session')
        tokens.add(item.session.token)
        tabs.set(record.id, record)
        sessions.set(record.id, item.session)
      }
    }
  } catch {
    tabs.clear()
    sessions.clear()
    writable = false
  }
  function rows() { return [...tabs.values()].filter(row => sessions.has(row.id)) }
  function save() {
    if (!writable || !unlocked()) return false
    const data = {version:1, rows:rows().map(row => ({...row, session:sessions.get(row.id)}))}
    const bytes = seal(storage, data)
    fs.writeFileSync(file + '.tmp', bytes, {mode:0o600, flush:true})
    fs.renameSync(file + '.tmp', file)
    return true
  }
  return {
    loadCloudTabs: rows,
    saveCloudTabs(list) {
      const updated = new Map()
      for (const value of list) {
        const row = tab(value)
        const previous = tabs.get(row.id)
        if (updated.has(row.id) || (previous && (previous.target !== row.target ||
            previous.launcherId !== row.launcherId))) throw Error('A tab cannot change identity')
        updated.set(row.id, row)
      }
      tabs = updated
      for (const id of sessions.keys()) if (!tabs.has(id)) sessions.delete(id)
      return save()
    },
    readSession(id) { return sessions.get(id) ?? null },
    saveSession(id, session) {
      if (session === null) sessions.delete(id)
      else {
        validate(tabs.get(id), session)
        for (const [key, item] of sessions) {
          if (key !== id && item.token === session.token) throw Error('Duplicate cloud capability')
          if (key === id && (item.token !== session.token || item.host !== session.host || (item.opened && !session.opened))) {
            throw Error('Session identity changed')
          }
        }
        sessions.set(id, session)
      }
      return save()
    }
  }
}
module.exports = {createVault}
