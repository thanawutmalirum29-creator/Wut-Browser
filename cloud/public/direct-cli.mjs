import { createHmac, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { join } from 'node:path'
import ipaddr from 'ipaddr.js'
import { digest } from './protocol.mjs'
import { endpoint, pairing } from './direct.mjs'

export async function administer(state, operation) {
  const origin = endpoint(process.env.WUT_DIRECT_ORIGIN)
  const revision = state.intent()
  if (!revision) throw Error('Host disabled')
  const { hostState } = await import('../host/state.mjs')
  const { id } = await hostState(join(state.directory, 'machine'))
  const pairs = pairing({ state, origin, id, revision })
  if (operation === 'revoke') return pairs.revoke()
  const answers = await lookup(new URL(origin).hostname, { all: true })
  if (!answers.length || answers.some(row => ipaddr.parse(row.address).range() !== 'unicast' ||
      row.address === '168.63.129.16')) throw Error('Public DNS required')
  const code = pairs.issue()
  const { token } = JSON.parse(Buffer.from(code.slice(5), 'base64url'))
  const key = digest(token)
  const nonce = randomBytes(32).toString('hex')
  const body = JSON.stringify({ id, nonce, handle: digest(key) })
  const proof = (channel, result) => {
    const value = ['wut-direct-v1', channel, origin, id, nonce].join('|')
    if (result?.id !== id || result.proof !== createHmac('sha256', key).update(value).digest('hex')) {
      throw Error('Direct host proof failed')
    }
  }
  const response = await fetch(origin + '/v1/direct/probe', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body, redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw Error('HTTPS probe failed')
  proof('https', await response.json())
  const url = origin.replace('https:', 'wss:') + '/v1/direct/probe'
  const message = await new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const timer = setTimeout(() => { ws.close(); reject(Error('WSS timeout')) }, 5000)
    ws.onopen = () => ws.url === url ? ws.send(body) : ws.close()
    ws.onmessage = event => { resolve(event.data); ws.close() }
    ws.onclose = ws.onerror = () => { clearTimeout(timer); reject(Error('WSS unavailable')) }
  })
  proof('wss', JSON.parse(message))
  console.log(code)
}
