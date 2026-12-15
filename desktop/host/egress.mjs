// Every browser connection, including redirects, workers and WSS, has to go
// through the same CONNECT-only proxy. Never send an IP learned from the
// player to a generic dialer. Resolve once and connect to that numeric answer.
import { lookup } from 'node:dns/promises'
import { createServer } from 'node:http'
import { connect, isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import ipaddr from 'ipaddr.js'

export function routable(address) {
  if (!isIP(address) || address.includes('%') || address === '168.63.129.16') return false
  const ip = ipaddr.parse(address)
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3))
}

export function website(value) {
  if (typeof value !== 'string' || value.length > 8192) return null
  const url = URL.parse(value)
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return null
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) return routable(host) ? url.href : null
  if (!host.includes('.') || host.endsWith('.') || /\.(local|localhost|lan|internal|home|arpa)$/i.test(host)) return null
  return url.href
}

export async function resolveTarget(authority, resolve = lookup) {
  // A URL parser alone would also accept paths, userinfo and query strings.
  if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\]):443$/i.test(authority)) throw new Error('CONNECT target')
  const url = website('https://' + authority)
  if (!url) throw new Error('HTTPS only')
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  const rows = isIP(host) ? [{ address: host }] : await resolve(host + '.', { all: true })
  const local = new Set(Object.values(networkInterfaces()).flat().map(x => x.address))
  if (!rows.length || rows.some(({ address }) => !routable(address) || local.has(address))) {
    throw new Error('Restricted network')
  }
  return (rows.find(({ address }) => isIP(address) === 4) ?? rows[0]).address
}

export async function tunnel({ onlyHost } = {}) {
  const sockets = new Set()
  const server = createServer({ maxHeaderSize: 4096, headersTimeout: 5000 }, (_req, res) => {
    res.writeHead(403, { Connection: 'close' }).end()
  })
  server.maxConnections = 128
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setTimeout(120000, () => socket.destroy())
  })
  server.on('connect', async (req, client, head) => {
    try {
      if (onlyHost && req.url !== onlyHost + ':443') throw new Error('Relay only')
      const host = await resolveTarget(req.url)
      if (client.destroyed) return
      const upstream = connect({ host, port: 443, timeout: 12000 })
      const close = () => { upstream.destroy(); client.destroy() }
      client.on('close', close)
      upstream.on('error', close).on('timeout', close).on('close', close)
      upstream.once('connect', () => {
        upstream.setTimeout(120000)
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) upstream.write(head)
        upstream.pipe(client).pipe(upstream)
      })
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close() { server.close(); for (const socket of sockets) socket.destroy() }
  }
}

export function browserOptions(executablePath, home, proxy, windowed = false) {
  return {
    executablePath, chromiumSandbox: true, headless: !windowed, timeout: 15000,
    env: { HOME: home, LANG: 'en_US.UTF-8', PATH: process.env.PATH,
      // Only explicit native windows receive display credentials. Do not
      // forward the session bus or copy the owner's browser configuration.
      ...(windowed && process.platform === 'linux' ? {
        DISPLAY: process.env.DISPLAY,
        XAUTHORITY: process.env.XAUTHORITY || process.env.HOME + '/.Xauthority'
      } : {}),
      // Windows must be able to resolve its real known folders to distinguish
      // the default browser profile from Playwright's private user-data-dir.
      // Keep scratch files per tab and never inherit the rest of the environment.
      ...(process.platform === 'win32' ? {
        ...Object.fromEntries(['SystemRoot', 'SystemDrive', 'windir', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA',
          'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData'].filter(k => process.env[k]).map(k => [k, process.env[k]])),
        TEMP: home, TMP: home
      } : {}) },
    args: ['--proxy-server=' + proxy.origin, '--proxy-bypass-list=<-loopback>',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--disable-sync', '--no-first-run', '--disable-extensions', '--disable-audio-output',
      '--disable-background-networking', '--disable-notifications', '--deny-permission-prompts',
      '--disable-breakpad', '--disable-crash-reporter', '--no-default-browser-check',
      '--auth-server-allowlist=*.invalid', '--disable-print-preview', '--disable-external-intent-requests']
  }
}
