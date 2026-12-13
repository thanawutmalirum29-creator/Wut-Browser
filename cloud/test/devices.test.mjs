import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomInt, sign } from 'node:crypto'
import { deviceAuth, fingerprint, pinVerifier } from '../devices.mjs'

test('a public device needs owner approval, fresh proof and PIN. Grants rotate and revoke', async () => {
  const server = 'https://runtime.example', origin = 'https://wut-cloud.invalid'
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const raw = pair.publicKey.export({ type: 'spki', format: 'der' })
  const id = fingerprint(raw)
  const publicKey = raw.toString('base64')
  const pin = randomInt(1000000).toString().padStart(6,'0')
  let time = 100000000, approved = []
  const verifier = await pinVerifier(pin)
  const auth = deviceAuth(server, () => ({ verifier, approved }), () => time)
  const challenge = () => auth.exchange(origin, { action: 'challenge', publicKey })
  assert.ok(!await challenge())
  approved = [id]
  const prove = async value => {
    const { nonce } = await challenge()
    const signature = sign('sha256', Buffer.from(JSON.stringify([server, origin, nonce])),
      { key: pair.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64')
    return { action: 'login', nonce, signature, publicKey, pin: value }
  }
  assert.ok(!await auth.exchange(origin, { pin }))
  const attempt = await prove(pin)
  assert.ok(!await auth.exchange(server, attempt))
  const grant = await auth.exchange(origin, attempt)
  assert.ok(!await auth.exchange(origin, attempt))
  assert.ok(auth.authorize(grant.token, origin) === id && !auth.authorize(grant.token, server))
  time += 900001
  assert.ok(!auth.authorize(grant.token, origin))
  const renew = () => auth.exchange(origin, { action: 'refresh', refresh: grant.refresh })
  const next = await renew()
  assert.ok(!await renew() && auth.authorize(next.token, origin))
  for (let i = 0; i < 5; i++) assert.ok(!await auth.exchange(origin, await prove(pin === '123456' ? '654321' : '123456')))
  assert.ok((await auth.exchange(origin, await prove(pin))).limited)
  approved = []
  assert.ok(!auth.authorize(next.token, origin) && !await auth.exchange(origin, { action: 'refresh', refresh: next.refresh }))
})
