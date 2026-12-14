// Browser and Electron run this in a dedicated worker with its own CSP.
// Android uses the same verifier in the packaged, origin-restricted receiver.
;(() => {
  'use strict'
  const native = typeof document !== 'undefined'
  if (native && location.hostname !== 'wut-cloud.invalid') return
  const protocol = 'wut-direct-v1'
  const hex = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
  const encode = value => new TextEncoder().encode(value)
  const toHex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('')
  const sha = async value => toHex(await crypto.subtle.digest('SHA-256', encode(value)))
  function check(ok) { if (!ok) throw Error('Unverified direct connection') }
  function problem(reason) { throw Object.assign(Error('Direct connection failed'), { reason }) }
  function publicOrigin(origin) {
    if (typeof origin !== 'string' || origin.length >= 262 || !origin.startsWith('https://')) return false
    const url = new URL(origin)
    if (url.origin !== origin || url.port) return false
    const host = url.hostname
    if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) {
      return !/\.(?:localhost|local|lan|internal|home|arpa|invalid)$/.test(host)
    }
    // URL.origin equality above rejects alternate encodings, ports and paths.
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false
    const [a, b, c] = host.split('.').map(Number)
    return a > 0 && a < 224 && a !== 10 && a !== 127 && host !== '168.63.129.16' &&
      !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && b === 168) &&
      !(a === 198 && (b === 18 || b === 19)) &&
      !['192.0.0', '192.0.2', '192.88.99', '192.175.48', '192.31.196', '192.52.193',
        '198.51.100', '203.0.113'].includes([a, b, c].join('.'))
  }
  const pending = new Map()
  if (native && window.WutPeer) window.WutPeer.onmessage = event => {
    const data = JSON.parse(event.data)
    pending.get(data.request)?.(data)
  }
  function peer(row, body) {
    return new Promise((resolve, reject) => {
      const request = crypto.randomUUID()
      const timer = setTimeout(() => finish({ status: 503 }), 24000)
      function finish({ status, value }) {
        pending.delete(request)
        clearTimeout(timer)
        if (value) resolve(value)
        else reject(Object.assign(Error('Peer unavailable'), { status }))
      }
      pending.set(request, finish)
      window.WutPeer.postMessage(JSON.stringify({ request, host: row.id, body }))
    })
  }
  function validate(row) {
    if (native && window.WutPeer && row?.peer && hex(row.id)) return row
    check(row && hex(row.id) && hex(row.token) && publicOrigin(row.origin))
    return row
  }
  const options = { credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' }
  async function request(row, path, body, auth = true) {
    const headers = auth ? { Authorization: 'Bearer ' + row.token } : {}
    if (body) headers['Content-Type'] = 'application/json'
    const response = await fetch(row.origin + path, {
      ...options, headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      keepalive: body?.op === 'close',
      signal: AbortSignal.timeout(body?.op === 'open' ? 45000 : path === '/v1/session' ? 20000 : 6000)
    })
    if (!response.ok) throw Object.assign(Error('Unavailable'), { status: response.status })
    const text = await response.text()
    check(text.length <= (path === '/v1/session' ? 4194304 : 16384))
    return JSON.parse(text)
  }
  function socket(row, body) {
    const url = row.origin.replace('https:', 'wss:') + '/v1/direct/probe'
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url)
      const finish = data => {
        clearTimeout(timer)
        ws.onclose = ws.onerror = null
        ws.close()
        if (data) resolve(data)
        else reject(Object.assign(Error('WebSocket unavailable'), { reason: 'wss' }))
      }
      const timer = setTimeout(() => finish(), 6000)
      ws.onerror = ws.onclose = () => finish()
      ws.onopen = () => ws.url === url ? ws.send(JSON.stringify(body)) : finish()
      ws.onmessage = event => {
        try { finish(typeof event.data === 'string' && event.data.length < 1024 && JSON.parse(event.data)) }
        catch { finish() }
      }
    })
  }
  async function prove(row) {
    validate(row)
    const secret = await sha(row.token)
    const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)))
    const body = { id: row.id, nonce, handle: await sha(secret) }
    for (const channel of ['https', 'wss']) {
      const reply = channel === 'https' ? await request(row, '/v1/direct/probe', body, false) : await socket(row, body)
      const text = [protocol, channel, row.origin, row.id, nonce].join('|')
      check(reply.id === row.id && reply.proof === toHex(await crypto.subtle.sign('HMAC', key, encode(text))))
    }
  }
  // The shell stores the encrypted grant, a non-exportable key and host metadata.
  // An invitation never enters storage. Android supplies a Keystore-backed list.
  function storage(action) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('wut.direct.v1', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('hosts', { keyPath: 'id' })
      open.onerror = open.onblocked = () => reject(Error('Storage unavailable'))
      open.onsuccess = () => {
        const db = open.result
        const tx = db.transaction('hosts', 'readwrite')
        const operation = action(tx.objectStore('hosts'))
        tx.oncomplete = () => { db.close(); resolve(operation.result) }
        tx.onabort = tx.onerror = () => { db.close(); reject(Error('Storage unavailable')) }
      }
    })
  }
  // Modify just the label in the same transaction that reads the grant.
  // A concurrent Forget in a second window must never recreate the entry.
  async function rename({ id, alias }) {
    check(hex(id) && typeof alias === 'string' && alias.length <= 48 &&
      alias.trim() && !/[\p{Cc}\p{Cf}]/u.test(alias))
    const existing = await storage(db => {
      const read = db.get(id)
      read.onsuccess = () => {
        if (read.result) db.put({ ...read.result, alias: alias.trim() })
      }
      return read
    })
    check(existing)
    return true
  }
  async function save(row) {
    const { id, origin, token, alias } = row
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode(id + origin) }, key, encode(token))
    await storage(db => db.put({ id, origin, bytes, key, iv, alias }))
  }
  async function rows() {
    if (native) return (await (await fetch('direct-config.json', options)).json()).map(validate)
    const saved = await storage(db => db.getAll())
    // A damaged entry must not disable other machines or prevent a new pairing.
    const entries = await Promise.allSettled(saved.map(async ({ id, origin, key, bytes, iv, alias }) => {
      const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encode(id + origin) }, key, bytes)
      return validate({ id, origin, token: new TextDecoder().decode(raw), alias })
    }))
    return entries.filter(entry => entry.status === 'fulfilled').map(entry => entry.value)
  }
  async function directory(row) {
    const start = performance.now()
    if (row.peer) {
      const info = await peer(row, { op: 'info' })
      check(info.id === row.id && info.status === 'Online')
      return { ...info, direct: true, ping: Math.round(performance.now() - start) }
    }
    await prove(row)
    const response = await request(row, '/v1/hosts')
    const h = response.hosts?.[0]
    check(response.hosts.length === 1 && h?.id === row.id && h.status === 'Online' &&
      typeof h.name === 'string' && (h.unbounded === true || (Number.isSafeInteger(h.capacity) && h.capacity >= 0)) &&
      Number.isSafeInteger(h.sessions) && h.sessions >= 0)
    return { ...h, name: row.alias || h.name, device: (await sha(await sha(row.token))).slice(0, 16), direct: true, ping: Math.round(performance.now() - start) }
  }
  let active, verifiedAt = 0
  async function handle({ op, value }) {
    if (op === 'session') {
      check(active && value.host === active.id)
      if (active.peer) return peer(active, value)
      try {
        if (value.op !== 'close' && performance.now() - verifiedAt >= 20000) {
          await prove(active)
          verifiedAt = performance.now()
        }
        return await request(active, '/v1/session', value)
      } catch (error) { verifiedAt = -Infinity; throw error }
    }
    if (op === 'rename' && !native) return rename(value)
    const saved = await rows()
    if (op === 'saved' && !native) {
      return Promise.all(saved.map(async row => ({
        id: row.id, name: row.alias || (row.peer ? "Wut" : new URL(row.origin).host), status: 'Unreachable',
        device: (await sha(await sha(row.token))).slice(0, 16)
      })))
    }
    if (op === 'pair' && !native) {
      let row
      try {
        check(typeof value === 'string' && /^WUT1\.[A-Za-z0-9_-]{1,1200}$/.test(value))
        row = validate(JSON.parse(atob(value.slice(5).replace(/-/g, '+').replace(/_/g, '/'))))
        check(row.protocol === protocol && row.scope === 'tabs' && Number.isSafeInteger(row.expires))
      } catch { problem('invalid') }
      if (row.expires <= Date.now() || row.expires > Date.now() + 660000) problem('expired')
      const previous = saved.find(h => h.id === row.id)
      await prove(row)
      const paired = await request(row, '/v1/direct/pair', { id: row.id })
      check(paired.id === row.id && paired.scope === 'tabs' && hex(paired.grant))
      const grant = { origin: row.origin, id: row.id, token: paired.grant, alias: previous?.alias }
      const result = await directory(grant)
      try { await save(grant) } catch { problem('storage') }
      return result
    }
    if (op === 'forget' && !native) {
      check(hex(value))
      await storage(db => db.delete(value))
      return true
    }
    check(op === 'list' || op === 'select')
    const candidates = op === 'list' || value === 'auto' ? saved : saved.filter(r => r.id === value)
    const results = await Promise.all(candidates.map(async row => {
      try { return await directory(row) } catch (e) {
        return { id: row.id, name: row.alias || (row.peer ? "Wut" : new URL(row.origin).host), status: 'Unreachable',
          reason: e.status === 403 ? 'denied' : e.status === 429 ? 'rate' : e.reason,
          device: (await sha(await sha(row.token))).slice(0, 16) }
      }
    }))
    if (op === 'list') return results
    if (!candidates.length) return null
    const best = results.filter(r => r.status === 'Online' && (value !== 'auto' || r.unbounded || r.sessions < r.capacity))
      .sort((a, b) => (a.sessions / (a.capacity || 1) - b.sessions / (b.capacity || 1)) || a.ping - b.ping)[0]
    check(best)
    active = candidates.find(r => r.id === best.id)
    verifiedAt = performance.now()
    return best
  }
  if (native) window.WutDirect = (op, value) => handle({ op, value })
  else self.onmessage = async ({ data }) => {
    try { self.postMessage({ id: data.id, result: await handle(data) }) }
    catch (e) { self.postMessage({ id: data.id, failed: true, status: e.status, reason: e.reason }) }
  }
})()
