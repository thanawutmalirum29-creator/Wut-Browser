// Only server-generated profile IDs can become path components. The per-host
// key never leaves this directory. Ed25519 also lets independent gateways
// verify a reconnect without sharing a credential or relying on an IP.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign,
  randomBytes, createCipheriv, createDecipheriv, hkdfSync } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

function sealedFile(file, secret, flush = false) {
  let pending = Promise.resolve()
  return {
    async load() {
      let bytes
      try { bytes = await readFile(file) }
      catch (e) { if (e.code === 'ENOENT') return []; throw e }
      const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]))
    },
    save(rows) {
      const body = JSON.stringify(rows)
      const write = async () => {
        if (!rows.length) return rm(file, { force: true })
        const nonce = randomBytes(12)
        const cipher = createCipheriv('aes-256-gcm', secret, nonce)
        const data = Buffer.concat([cipher.update(body), cipher.final()])
        await writeFile(file + '.new', Buffer.concat([nonce, cipher.getAuthTag(), data]), { mode: 0o600, flush })
        await rename(file + '.new', file)
      }
      pending = pending.catch(() => {}).then(write)
      return pending
    }
  }
}

export async function hostState(directory) {
  await mkdir(directory, { mode: 0o700, recursive: true })
  const machine = join(directory, 'identity.pem')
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
  const secret = label => hkdfSync('sha256', pem, id, label, 32)
  return {
    key, id,
    signature(origin, nonce) {
      return sign(null, Buffer.from('wut-host-v1:' + origin + ':' + nonce), privateKey).toString('hex')
    },
    ...sealedFile(join(directory, 'tabs.bin'), secret('wut-tabs-v1')),
    // Guest access belongs to one explicit opt-in. A previous consent cannot
    // be restored by copying a stale file over a new installation.
    peerState(revision) {
      return sealedFile(join(directory, 'peers.bin'), secret('wut-peers-v1:' + revision), true)
    }
  }
}
