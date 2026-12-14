import { createHmac, randomBytes } from 'node:crypto'
import qrcode from 'qrcode-generator'
import { lookup } from 'node:dns/promises'
import { join } from 'node:path'
import { digest } from './protocol.mjs'
import { endpoint, pairing, publicAddress } from './direct.mjs'

// Local-only renderer. Four white modules surround the symbol. Two pixels
// per cell keep modules square in a normal dark or light terminal.
export function terminalInvitation(code) {
  const qr = qrcode(0, 'M')
  qr.addData(code, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  const dark = (y, x) => x >= 0 && x < n && y >= 0 && y < n && qr.isDark(y, x)
  const lines = []
  for (let y = -4; y < n + 4; y += 2) {
    let line = ''
    for (let x = -4; x < n + 4; x++) {
      line += ' ▀▄█'[Number(dark(y, x)) + 2 * Number(dark(y + 1, x))]
    }
    lines.push('\x1b[30;107m' + line + '\x1b[0m')
  }
  return lines.join('\n')
}

export async function administer(state, operation, device) {
  const origin = endpoint(process.env.WUT_DIRECT_ORIGIN)
  const revision = state.intent()
  if (!revision) throw Error('Host disabled')
  const { hostState } = await import('../host/state.mjs')
  const { id } = await hostState(join(state.directory, 'machine'))
  const pairs = pairing({ state, origin, id, revision })
  if (operation === 'revoke') return pairs.revoke(device)
  if (operation === 'devices') return console.log(JSON.stringify(pairs.devices()))
  if (operation !== 'code') throw Error('Invalid operation')
  const answers = await lookup(new URL(origin).hostname, { all: true })
  if (!answers.length || answers.some(row => !publicAddress(row.address))) throw Error('Public address required')
  const key = digest(pairs.probe())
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
  const code = pairs.issue()
  // The caller explicitly opts in only for an interactive owner terminal.
  if (device === 'qr') {
    console.error('Private connection code · one use · 10 minutes')
    console.error(terminalInvitation(code))
  }
  console.log(code)
}
