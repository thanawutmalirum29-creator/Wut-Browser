import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import { openSync, closeSync, fstatSync, readFileSync, constants, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import ipaddr from 'ipaddr.js'
import { Failure, requireValue } from './providers/http.mjs'

export function secret(path) {
  requireValue(isAbsolute(path))
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    requireValue(stat.isFile() && (stat.mode & 0o077) === 0 && stat.size <= 1024 * 1024, 'permissions')
    return readFileSync(fd, 'utf8').trim()
  } finally { closeSync(fd) }
}

export function journal(path) {
  // Single controller process per journal. Missing/corrupt state must never reset spending.
  const data = JSON.parse(secret(path))
  requireValue(Array.isArray(data.holds) && data.limits && typeof data.limits === 'object' && !Array.isArray(data.limits))
  return { data, save() {
    const tmp = path + '.' + randomUUID()
    writeFileSync(tmp, JSON.stringify(data) + '\n', { mode: 0o600, flag: 'wx', flush: true })
    renameSync(tmp, path)
  } }
}

export function origin(value) {
  const url = new URL(value)
  requireValue(url.protocol === 'https:' && url.origin === value && url.port !== '0' && !url.hostname.includes('*'))
  return url
}

export async function publicDestination(value, resolve = lookup) {
  const url = origin(value)
  const host = url.hostname
  // Management only speaks to operator-enrolled, TLS-authenticated public DNS names.
  requireValue(!isIP(host) && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) && !host.endsWith('.internal') &&
    !host.endsWith('.local') && host !== 'metadata.google.internal', 'destination')
  const addresses = await resolve(host, { all: true, verbatim: true })
  requireValue(addresses.length && addresses.every(({ address }) => {
    const ip = ipaddr.parse(address)
    return address !== '168.63.129.16' && ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3))
  }), 'destination')
  return addresses[0]
}

export async function runtime(host, minIdle = null) {
  const pin = await publicDestination(host.origin)
  const key = secret(host.drainKeyFile)
  requireValue(/^[\w-]{32,128}$/.test(key))
  const data = await new Promise((resolve, reject) => {
    const req = request(host.origin + '/internal/drain', {
      method: 'POST', agent: false, family: pin.family, autoSelectFamily: false,
      lookup: (_, __, done) => done(null, pin.address, pin.family),
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }
    }, res => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('error', reject)
      res.on('data', part => {
        raw += part
        if (raw.length > 4096) res.destroy(new Error('size'))
      })
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) throw new Failure('busy')
          resolve(JSON.parse(raw))
        } catch (e) { reject(e) }
      })
    })
    req.on('error', reject)
    req.end(JSON.stringify({ minIdle, id: host.id }))
  })
  requireValue(data.serverId === host.origin && (minIdle === null ||
    (data.draining === true && data.playing === 0 && data.reserved === 0)), 'busy')
  return data
}
