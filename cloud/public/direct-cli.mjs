import { createHmac, randomBytes } from 'node:crypto'
import qrcode from 'qrcode-generator'
import { WebSocket } from 'ws'
import { lookup } from 'node:dns/promises'
import { join } from 'node:path'
import { digest } from './protocol.mjs'
import { endpoint, pairing, publicAddress } from './direct.mjs'

// Local-only renderer. Four white modules surround the symbol. Two pixels
// per cell keep modules square in a normal dark or light terminal.
export function terminalInvitation(code, compact = false) {
  const qr = qrcode(0, compact ? 'L' : 'M')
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

export function operatorMessage(error) {
  const code = error.cause?.code ?? error.code ?? ''
  if (error.message === 'Direct CORS preflight failed') return 'CORS refused the Web origin. Use the same Preview URL that supplied the setup command.'
  if (error.message === 'WSS unavailable' || error.message === 'WSS timeout') return 'WebSocket upgrade failed. Check that HTTPS proxies forward WSS on TCP 443.'
  if (error.message === 'Direct host proof failed') return 'HMAC verification failed. Check that HTTPS and WSS both reach this Host.'
  if (error.message === 'Public address required' || ['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'No public IP or usable DNS record. Check incoming IPv4 and DNS.'
  if (/CERT|TLS|SSL|ISSUER/.test(code)) return 'TLS certificate not ready or invalid. Check time, firewall TCP 80/443 and Caddy issuance.'
  if (code === 'ECONNREFUSED') return 'HTTPS refused. Wait for Caddy or check TCP 443.'
  return 'No verified HTTPS response. Check DNS, TCP 80/443 and access from the VPS to its own public address.'
}

export async function administer(state, operation, device) {
  const origin = endpoint(process.env.WUT_DIRECT_ORIGIN)
  const revision = state.intent()
  if (!revision) throw Error('Host disabled')
  const { hostState } = await import('../host/state.mjs')
  const { id } = await hostState(join(state.directory, 'machine'))
  const pairs = pairing({ state, origin, id, revision })
  if (operation === 'delegate') return pairs.delegate(device)
  if (operation === 'pending') return console.log(JSON.stringify({nonce:pairs.pending()?.nonce ?? null}))
  if (operation === 'finish') {
    if (!pairs.finishUpdate(...device.split(':'))) throw Error('Stale update receipt')
    return
  }
  if (operation === 'revoke') return pairs.revoke(device)
  if (operation === 'devices') return console.log(JSON.stringify(pairs.devices()))
  if (!['code', 'verify'].includes(operation)) throw Error('Invalid operation')
  // A CLI without Origin bypasses the browser's allowlist. Check the exact
  // Web origin and header set before issuing a new, single-use invitation.
  const player = process.env.WUT_PLAYER_ORIGINS?.split(',').filter(Boolean)[0] || 'https://wut-browser-web.pages.dev'
  try {
    const answers = await lookup(new URL(origin).hostname, { all: true })
    if (!answers.length || answers.some(row => !publicAddress(row.address))) throw Error('Public address required')
    await verifyRoutes({ origin, player, id, pairs })
  } catch (error) {
    throw Object.assign(Error('Direct checks failed'), { operatorMessage: operatorMessage(error) })
  }
  if (operation === 'verify') return console.log('Host-side HTTPS / CORS / WSS / HMAC passed')
  const code = pairs.issue()
  // The caller explicitly opts in only for an interactive owner terminal.
  console.log(code)
  if (device === 'qr' || device === 'compact') {
    console.error('HTTPS / CORS / WSS / HMAC passed from Host. Verify a remote device next.')
    console.error('Private connection code · one use · 10 minutes')
    console.error(terminalInvitation(code, device === 'compact'))
  }
}

export async function verifyRoutes({ origin, player, id, pairs }) {
  for (const [path, method] of [['direct/probe', 'POST'], ['direct/pair', 'POST'], ['hosts', 'GET'], ['session', 'POST']]) {
    const response = await fetch(origin + '/v1/' + path, { method: 'OPTIONS', redirect: 'error',
      signal: AbortSignal.timeout(5000), headers: { Origin: player, 'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': 'authorization,content-type' } })
    const permits = key => (response.headers.get('access-control-allow-' + key) || '').toLowerCase().split(/,\s*/)
    if (response.status !== 204 || response.headers.get('access-control-allow-origin') !== player ||
        !permits('methods').includes(method.toLowerCase()) ||
        !['content-type', 'authorization'].every(name => permits('headers').includes(name))) {
      throw Error('Direct CORS preflight failed')
    }
  }
  const key = digest(pairs.probe())
  const nonce = randomBytes(32).toString('hex')
  const body = JSON.stringify({ id, nonce, handle: digest(key) })
  const proof = (channel, result) => {
    const value = ['wut-direct-v1', channel, origin, id, nonce].join('|')
    if (result?.id !== id || result.proof !== createHmac('sha256', key).update(value).digest('hex')) {
      throw Error('Direct host proof failed')
    }
  }
  const response = await fetch(origin + '/v1/direct/probe', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: player },
    body, redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (!response.ok || response.headers.get('access-control-allow-origin') !== player) throw Error('HTTPS probe failed')
  proof('https', await response.json())
  const url = origin.replace('https:', 'wss:') + '/v1/direct/probe'
  const message = await new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { origin: player, followRedirects: false, maxPayload: 1024 })
    const timer = setTimeout(() => { ws.close(); reject(Error('WSS timeout')) }, 5000)
    ws.onopen = () => ws.url === url ? ws.send(body) : ws.close()
    ws.onmessage = event => { resolve(event.data); ws.close() }
    ws.onclose = ws.onerror = () => { clearTimeout(timer); reject(Error('WSS unavailable')) }
  })
  proof('wss', JSON.parse(message))
}
