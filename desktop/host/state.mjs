// Only server-generated profile IDs can become path components. The per-host
// key never leaves this directory. Ed25519 also lets independent gateways
// verify a reconnect without sharing a credential or relying on an IP.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign,
  randomBytes, createCipheriv, createDecipheriv, hkdfSync } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function hostState(directory) {
  await mkdir(directory, { mode: 0o700, recursive: true })
  const machine = join(directory, 'identity.pem')
  const state = join(directory, 'tabs.bin')
  const peers = join(directory, 'peers.bin')
  let pem
  try { pem = await readFile(machine) }
  catch (e) {
    if (e.code !== 'ENOENT') throw e
    const { privateKey } = generateKeyPairSync('ed25519')
    pem = Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' }))
    await writeFile(machine, pem, { mode: 0o600, flag: 'wx' })
  }
  const privateKey = createPrivateKey(pem)
  const key = createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).toString('hex')
  const id = createHash('sha256').update(key).digest('hex')
  const secret = hkdfSync('sha256', pem, id, 'wut-tabs-v1', 32)
  const peerSecret = hkdfSync('sha256', pem, id, 'wut-peer-authority-v1', 32)
  const validRevision = value => typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  let pending = Promise.resolve()
  let peerPending = Promise.resolve()
  return {
    key, id,
    async loadPeerAuthority(revision) {
      if (!validRevision(revision)) throw Error('Invalid owner revision')
      await peerPending
      let bytes
      try { bytes = await readFile(peers) }
      catch (e) { if (e.code === 'ENOENT') return null; throw e }
      const decipher = createDecipheriv('aes-256-gcm', peerSecret, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      const record = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]))
      if (!record || !validRevision(record.revision) || !record.authority || typeof record.authority !== 'object') {
        throw Error('Invalid peer authority checkpoint')
      }
      return record.revision === revision ? record.authority : null
    },
    savePeerAuthority(revision, authority) {
      if (!validRevision(revision)) throw Error('Invalid owner revision')
      // Copy before queuing, and commit replay reservations before dispatch.
      const body = JSON.stringify({ revision, authority })
      const write = async () => {
        if (authority == null) {
          await rm(peers, { force: true })
          await rm(peers + '.new', { force: true })
          return
        }
        const nonce = randomBytes(12)
        const cipher = createCipheriv('aes-256-gcm', peerSecret, nonce)
        const data = Buffer.concat([cipher.update(body), cipher.final()])
        await writeFile(peers + '.new', Buffer.concat([nonce, cipher.getAuthTag(), data]), { mode: 0o600, flush: true })
        await rename(peers + '.new', peers)
      }
      peerPending = peerPending.catch(() => {}).then(write)
      return peerPending
    },
    signature(origin, nonce) {
      return sign(null, Buffer.from('wut-host-v1:' + origin + ':' + nonce), privateKey).toString('hex')
    },
    async load() {
      let bytes
      try { bytes = await readFile(state) }
      catch (e) { if (e.code === 'ENOENT') return []; throw e }
      const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]))
    },
    save(tabs) {
      const body = JSON.stringify(tabs)
      const write = async () => {
        if (!tabs.length) return rm(state, { force: true })
        const nonce = randomBytes(12)
        const cipher = createCipheriv('aes-256-gcm', secret, nonce)
        const data = Buffer.concat([cipher.update(body), cipher.final()])
        await writeFile(state + '.new', Buffer.concat([nonce, cipher.getAuthTag(), data]), { mode: 0o600 })
        await rename(state + '.new', state)
      }
      pending = pending.catch(() => {}).then(write)
      return pending
    }
  }
}
