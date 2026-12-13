import { readFile } from 'node:fs/promises'
import ipaddr from 'ipaddr.js'

function reservedTarget(hostname) {
  const host = hostname.replace(/^\[|\]$|\.$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (['metadata', 'metadata.google.internal', 'instance-data', 'instance-data.ec2.internal',
    '168.63.129.16', '100.100.100.200', 'fd00:ec2::254'].includes(host)) return true
  if (!ipaddr.isValid(host)) return false
  return ipaddr.process(host).range() !== 'unicast'
}

// The runtime owner supplies this file. Only public IDs, labels and bounded
// preferences cross the wire. Neither clients nor providers supply game URLs.
export function catalog(entries, base = new Map([['orbit-catch', { id: 'orbit-catch', title: 'Orbit Catch' }]])) {
  const games = new Map(base)
  if (!Array.isArray(entries)) throw new Error('WUT_GAMES must be a JSON array')
  for (const { id, title, url, assets, sockets } of entries) {
    const target = new URL(url)
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id) || games.has(id) ||
        typeof title !== 'string' || !title.trim() || title.length > 80 ||
        target.protocol !== 'https:' || target.username || target.password || target.hostname.endsWith('.invalid') || reservedTarget(target.hostname)) {
      throw new Error('Each game needs a unique ID, a title and an HTTPS URL without credentials')
    }
    const game = { id, title, url: target.href }
    for (const [name, origins] of Object.entries({ assets, sockets })) {
      if (origins === undefined) continue
      if (!Array.isArray(origins) || origins.length > 32 || !origins.every(value => {
        const url = new URL(value)
        return url.protocol === 'https:' && url.origin === value && !reservedTarget(url.hostname) &&
          !url.hostname.includes('*') && !url.hostname.endsWith('.invalid')
      })) throw new Error('Invalid allowed origin')
      game[name] = origins
    }
    games.set(id, game)
  }
  return games
}

function snapshot(base, data) {
  const { schema, revision, providers = [], notice = '', mode = 'auto', games = [] } = data
  const label = value => typeof value === 'string' && value.length <= 80 && value.trim() && !/\p{C}/u.test(value)
  if (schema !== 1 || !Number.isSafeInteger(revision) || revision < 0 ||
      !Array.isArray(providers) || !providers.every(label) ||
      typeof notice !== 'string' || notice.length > 240 ||
      !['auto', 'balanced', 'battery', 'performance'].includes(mode) ||
      Object.keys(data).some(k => !['schema', 'revision', 'providers', 'notice', 'mode', 'games'].includes(k))) {
    throw new Error('Invalid update')
  }
  return { games: catalog(games, base), update: { schema, revision, notice, mode, providers: [...new Set(providers)] } }
}

export function channel(base, path, read = readFile) {
  let current = snapshot(base, { schema: 1, revision: 0 })
  let loading
  async function refresh() {
    try {
      const source = await read(path, 'utf8')
      if (source.length > 256 * 1024) throw new Error('Large update')
      const next = snapshot(base, JSON.parse(source))
      if (next.update.revision > current.update.revision) current = next
      if (next.update.revision < current.update.revision) throw new Error('Old update')
      return current
    } catch {
      return { ...current, update: { ...current.update, stale: true } }
    } finally { loading = null }
  }
  return () => path ? (loading ??= refresh()) : current
}
