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
  let pending = Promise.resolve()
  return {
    key, id,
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
