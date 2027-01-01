// Browser and Electron run this in a dedicated worker with its own CSP.
// Android uses the same verifier in the packaged, origin-restricted receiver.
;(() => {
  'use strict'
  const native = typeof document !== 'undefined'
  if (native && location.hostname !== 'wut-cloud.invalid') return
  const protocol = 'wut-direct-v1'
  const hostError = code => ['recovering','single','occupied'].includes(code) ? {error:code} : {}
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
  // Browser workers cannot open TCP. Only the distribution or an explicit
  // owner override can authorize a relay. Never fetch an origin from the QR.
  async function approvedRelay(ticket, override) {
    if (ticket.relay!==true || ticket.seededGrant!==true) problem('native')
    let origin = override
    try {
      if (!origin) {
        const config = await fetch(new URL('network.json',self.location.href),{
          ...options,mode:'same-origin',signal:AbortSignal.timeout(4000)
        })
        if (!config.ok) problem('relay')
        const text = await config.text()
        check(text.length <= 4096)
        origin = JSON.parse(text).relay
      }
      check(publicOrigin(origin))
    } catch { problem('relay') }
    if (ticket.relayHash !== undefined && ticket.relayHash !== await sha(origin)) problem('mismatch')
    return origin
  }
  const unhex = s => Uint8Array.from(s.match(/../g), byte=>parseInt(byte,16))
  async function webPeer(row,body) {
    check(!native && hex(row.id) && hex(row.token) && publicOrigin(row.origin) && row.peer===true)
    const mac = await crypto.subtle.importKey('raw',unhex(row.token),{name:'HMAC',hash:'SHA-256'},false,['sign'])
    const key = async direction => crypto.subtle.importKey('raw',
      await crypto.subtle.sign('HMAC',mac,encode('WUT2|'+row.id+'|'+direction)),'AES-GCM',false,
      [direction==='request'?'encrypt':'decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const payload = encode(JSON.stringify({at:Date.now(),body}))
    check(payload.length+60<=131072)
    const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv},await key('request'),payload)
    const packet = new Uint8Array(44+cipher.byteLength)
    packet.set(unhex(await sha(row.token)))
    packet.set(iv,32)
    packet.set(new Uint8Array(cipher),44)
    // Keep the signed relay identity in the grant. Only the official Pages
    // receiver can use its same-origin route to that exact service.
    const viaPages = self.location.origin === 'https://wut-browser-web.pages.dev' &&
      row.origin === 'https://wut-scan-qr.thanawutmalirum29.workers.dev'
    const endpoint = viaPages ? self.location.origin : row.origin
    const response = await fetch(endpoint+'/route/'+row.id,{...options,method:'POST',
      ...(viaPages ? {mode:'same-origin',referrerPolicy:'origin'} : {}),
      headers:{'Content-Type':'application/octet-stream'},body:packet,signal:AbortSignal.timeout(22000)})
    if (!response.ok) throw Object.assign(Error('Relay unavailable'),{status:response.status,reason:'peer'})
    const size=Number(response.headers.get('content-length') ?? response.headers.get('x-wut-length'))
    if (!Number.isSafeInteger(size) || size<28 || size>4194304 || !response.body) problem('response')
    const answer = new Uint8Array(size)
    let pos=0
    const stream=response.body.getReader()
    try {
      while (true) {
        const {value,done}=await stream.read()
        if (done) break
        if (pos+value.length>size) problem('response')
        answer.set(value,pos)
        pos+=value.length
      }
    } finally { await stream.cancel().catch(()=>{}) }
    if (pos!==size) problem('response')
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:answer.subarray(0,12),
      additionalData:await crypto.subtle.digest('SHA-256',packet)},await key('response'),answer.subarray(12))
    const result=JSON.parse(new TextDecoder().decode(plain))
    if (result.ok===false && result.error==='clock') problem('skew')
    if (result.ok!==true || !result.value) throw Object.assign(Error('Host declined'),{
      status:({busy:429,single:429,occupied:429,gone:410,recovering:503})[result.error] || 403,reason:'peer',
      ...(result.ok===false ? hostError(result.error) : {})})
    return result.value
  }
  async function webPair(value,trace) {
    const ticket = await measure(trace,'code',()=>{
      try {
        check(!native && /^WUT2\.[A-Za-z0-9_-]{1,1200}$/.test(value.peerCode))
        const data=JSON.parse(atob(value.peerCode.slice(5).replace(/-/g,'+').replace(/_/g,'/')))
        check(data.protocol==='wut-peer-v2' && data.scope==='tabs' && hex(data.id) && hex(data.token))
        check(Number.isSafeInteger(data.expires) && (data.relayHash === undefined || hex(data.relayHash)))
        if ('reusable' in data) check(data.reusable === true && data.expires === 0 && data.seededGrant === true)
        return data
      } catch { problem('invalid') }
    })
    await measure(trace,'clock',()=>{
      if (!ticket.reusable && (ticket.expires<=Date.now() || ticket.expires>Date.now()+330000)) problem('expired')
    })
    const origin=await measure(trace,'endpoint',()=>approvedRelay(ticket,value.relay))
    // Two tabs may scan the same invitation at once. Read the latest vault
    // only after the first scan has confirmed or staged this device.
    const pair = () => redeemPeer(ticket,origin,trace)
    if (ticket.reusable && globalThis.navigator?.locks) {
      return navigator.locks.request('wut.direct.pair.' + ticket.id,pair)
    }
    return pair()
  }
  async function redeemPeer(ticket,origin,trace) {
    const saved = await savedRows(ticket.reusable === true,trace)
    if (!ticket.reusable && ticket.expires<=Date.now()) await measure(trace,'clock',()=>problem('expired'))
    const row={id:ticket.id,token:ticket.token,origin,peer:true}
    // Re-scanning a reusable code keeps the device's current app permissions.
    const invitation = ticket.reusable ? await sha('WUT2|invite|' + ticket.token) : undefined
    const matches = r=>r.peer && r.id===row.id && r.origin===origin
    const existing = saved.find(r=>matches(r) && !r.pending)
    const staged = saved.find(r=>matches(r) && r.pending && r.invitation===invitation)
    if (ticket.reusable && (existing || staged)) {
      retry={id:row.id}
      try {
        return await handle({op:'inspect',value:row.id},trace)
      } catch (error) {
        // Preserve unconfirmed grants on transport failure too. Only retry
        // enrollment after a denial, never for a confirmed, unchanged QR.
        if (existing?.invitation === invitation || ![401,403].includes(error.status)) throw error
      }
    }
    const seed=toHex(crypto.getRandomValues(new Uint8Array(32)))
    const grant={...row,invitation,token:await sha(['wut-peer-v2','grant',row.id,row.token,seed].join('|')),
      alias:saved.find(h=>h.id===row.id)?.alias}
    await measure(trace,'storage',async()=>{
      try {
        await save(grant,true)
        check((await rows(true)).some(h=>h.pending && h.id===grant.id && h.peer && h.token===grant.token))
      } catch { problem('storage') }
    })
    retry={id:row.id}
    await measure(trace,'pair',async()=>{
      // The host can display the invitation while its relay socket is opening.
      // Reuse this scan's seed. A lost acknowledgement may already have spent the ticket.
      const deadline = ticket.reusable ? Date.now() + 6000 : Math.min(ticket.expires, Date.now() + 6000)
      for (let attempt = 0; ; attempt++) {
        try {
          const ack = await webPeer(row, { op:'pair', name:'Wut Web', seed })
          if (ack.id !== row.id || ack.grant !== grant.token) problem('response')
          break
        } catch (error) {
          const disconnected = error.name === 'TypeError' || error.name === 'TimeoutError'
          if (!disconnected && ![502,503,504].includes(error.status)) throw error
          const info = await webPeer(grant, { op:'info' }).catch(() => null)
          if (info?.id === row.id) break
          const wait = 600 * 2 ** attempt
          if (attempt >= 3 || Date.now() + wait >= deadline) throw error
          await new Promise(resolve => setTimeout(resolve, wait))
          if (Date.now() >= deadline) throw error
        }
      }
    })
    // Use the same compare-and-promote transaction as a reload after a
    // dropped reply. A concurrent Forget must not be undone.
    return handle({op:'inspect',value:row.id},trace)
  }
  function peer(row, body) {
    if (!native) return webPeer(row,body)
    return new Promise((resolve, reject) => {
      const request = crypto.randomUUID()
      const timer = setTimeout(() => finish({ status: 503 }), 24000)
      function finish({ status, value, error, issue }) {
        pending.delete(request)
        clearTimeout(timer)
        if (value) resolve(value)
        else reject(Object.assign(Error('Peer unavailable'), { status, issue,
          ...hostError(error) }))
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
  // Only enumerated measurements cross the diagnostic channel. Never send
  // URLs, raw exceptions, request bodies, names or identifiers to the report.
  let blockedAt = -Infinity
  if (!native) self.addEventListener('securitypolicyviolation', event => {
    if (event.effectiveDirective === 'connect-src') blockedAt = performance.now()
  })
  async function measure(trace, stage, action) {
    const start = performance.now()
    const end = (state, extra) => trace?.({ stage, state, ms: Math.round(performance.now() - start), ...extra })
    try {
      const value = await action()
      end('PASS', ['https', 'pair', 'discovery'].includes(stage) ? { status: 200 } : {})
      return value
    } catch (error) {
      if (blockedAt >= start) error.reason = 'csp'
      error.reason ||= error.name === 'TimeoutError' ? 'timeout' : error.status ? 'http' : 'network'
      end('FAIL', { status: error.status, reason: error.reason })
      throw error
    }
  }
  async function request(row, path, body, auth = true, responseReceived) {
    const headers = auth ? { Authorization: 'Bearer ' + row.token } : {}
    if (body) headers['Content-Type'] = 'application/json'
    const response = await fetch(row.origin + path, {
      ...options, headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      keepalive: body?.op === 'close',
      signal: AbortSignal.timeout(body?.op === 'open' ? 45000 : path === '/v1/session' ? 20000 : 6000)
    })
    responseReceived?.(response.status)
    if (response.status !== 200) throw Object.assign(Error('Unavailable'), { status: response.status })
    const text = await response.text()
    check(text.length <= (path === '/v1/session' ? 4194304 : 16384))
    try { return JSON.parse(text) } catch { problem('response') }
  }
  function socket(row, body, opened) {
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
      ws.onopen = () => {
        if (ws.url !== url) return finish()
        opened?.()
        ws.send(JSON.stringify(body))
      }
      ws.onmessage = event => {
        try { finish(typeof event.data === 'string' && event.data.length < 1024 && JSON.parse(event.data)) }
        catch { finish() }
      }
    })
  }
  async function prove(row, trace) {
    validate(row)
    const secret = await sha(row.token)
    const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)))
    const body = { id: row.id, nonce, handle: await sha(secret), features: true }
    const verify = async (channel, reply) => {
      const text = [protocol, channel, row.origin, row.id, nonce].join('|')
      if (reply?.id !== row.id || reply.proof !== toHex(await crypto.subtle.sign('HMAC', key, encode(text)))) problem('proof')
    }
    const start = performance.now()
    const pass = (stage, status) => trace?.({ stage, state: 'PASS', ms: Math.round(performance.now() - start), status })
    let seen = false
    const reply = await measure(trace, 'https', async () => {
      try {
        return await request(row, '/v1/direct/probe', body, false, status => {
          seen = true
          pass('endpoint')
          pass('tls')
          pass('cors', status)
        })
      } catch (error) {
        // The browser hides DNS/TLS and preflight errors behind TypeError.
        // Only a separate, credential-free opaque response can establish TLS.
        if (trace && !seen && error.name === 'TypeError') {
          try {
            await fetch(row.origin + '/v1/hosts', { ...options, mode: 'no-cors', signal: AbortSignal.timeout(4500) })
            pass('endpoint')
            pass('tls')
            error.reason = 'preflight'
            trace({ stage: 'cors', state: 'FAIL', reason: 'preflight', ms: Math.round(performance.now() - start) })
          } catch { /* TLS and reachability remain unknown. */ }
        }
        throw error
      }
    })
    await measure(trace, 'httpsProof', () => verify('https', reply))
    const at = performance.now()
    await measure(trace, 'wssProof', async () => {
      let opened = false
      try {
        const result = await socket(row, body, () => {
          opened = true
          trace?.({ stage: 'wss', state: 'PASS', ms: Math.round(performance.now() - at) })
        })
        await verify('wss', result)
      } catch (error) {
        if (!opened) trace?.({ stage: 'wss', state: 'FAIL', reason: 'wss', ms: Math.round(performance.now() - at) })
        throw error
      }
    })
    return reply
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
        let operation
        try { operation = action(tx.objectStore('hosts')) }
        catch { tx.abort(); db.close(); reject(Error('Storage unavailable')); return }
        tx.oncomplete = () => { db.close(); resolve(operation.result) }
        tx.onabort = tx.onerror = () => { db.close(); reject(Error('Storage unavailable')) }
      }
    })
  }
  // A paired tab belongs to one grant. Its credential and stream settings
  // are sealed under that grant's non-exportable key and disappear on Forget.
  const tabId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
  const launcher = value => value === 'main' || tabId(value)
  const tabData = (host, id, profile) => encode(['wut-tab-v1',host,id,profile].join('|'))
  async function openTabRecord(row, id, profile) {
    const entry = row.tabs?.[id]
    check(entry && entry.profile === profile && tabId(id) && launcher(profile))
    const bytes = await crypto.subtle.decrypt({name:'AES-GCM',iv:entry.iv,
      additionalData:tabData(row.id,id,profile)},row.key,entry.bytes)
    const data = JSON.parse(new TextDecoder().decode(bytes))
    check(data.session.direct && data.session.host === row.id && hex(data.session.token) &&
      (data.session.requested === row.id || data.session.requested === 'auto') &&
      typeof data.session.opened === 'boolean' && new URL(data.site).protocol === 'https:')
    return data
  }
  async function tabIndex() {
    const hosts = await storage(db=>db.getAll())
    const result = []
    for (const row of hosts) {
      if (!hex(row.id)) continue
      for (const [id,entry] of Object.entries(row.tabs || {})) {
        try {
          const {site,session} = await openTabRecord(row,id,entry.profile)
          // No tab tokens, page content or sign-in paths in the shell.
          result.push({id,launcherId:entry.profile,url:site,target:session.requested,resumeHost:row.id})
        } catch { /* Isolate a damaged record from its neighbours. */ }
      }
    }
    return result
  }
  async function tabRecord(op, {host,id,profile,session,site}) {
    check(hex(host) && tabId(id) && launcher(profile))
    if (op === 'forgetTab') {
      await storage(db=>{
        const read = db.get(host)
        read.onsuccess = () => {
          const row = read.result
          if (row?.tabs?.[id]?.profile === profile) {
            delete row.tabs[id]
            db.put(row)
          }
        }
        return read
      })
      return true
    }
    const row = await storage(db=>db.get(host))
    check(row && active?.id === host)
    const secret = await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,
      additionalData:encode((row.peer?'WUT2|':'')+row.id+row.origin)},row.key,row.bytes)
    check(active.token === new TextDecoder().decode(secret))
    if (op === 'readTab') return (await openTabRecord(row,id,profile)).session
    check(session.direct === true && session.host === host && hex(session.token) &&
      (session.requested === host || session.requested === 'auto') && typeof session.opened === 'boolean')
    if (row.tabs?.[id]) {
      const prior = (await openTabRecord(row,id,profile)).session
      check(prior.token === session.token && prior.requested === session.requested)
      if (prior.opened) session.opened = true
    }
    const url = new URL(site)
    check(url.protocol === 'https:')
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const bytes = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:tabData(host,id,profile)},
      row.key,encode(JSON.stringify({site:url.origin+'/',session})))
    // Re-read in the write transaction. Never undo another window's Forget,
    // re-pair, close or newer update while ciphertext was being prepared.
    let committed = false
    await storage(db=>{
      const read = db.get(host)
      read.onsuccess = () => {
        const current = read.result
        if (!current || toHex(current.iv) !== toHex(row.iv) ||
            toHex(current.tabs?.[id]?.iv) !== toHex(row.tabs?.[id]?.iv)) return
        current.tabs ??= {}
        current.tabs[id] = {profile,iv,bytes}
        db.put(current)
        committed = true
      }
      return read
    })
    check(committed)
    return true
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
  async function save(row, pending = false) {
    const { id, origin, token, alias } = row
    const peer = row.peer===true
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode((peer?'WUT2|':'') + id + origin) }, key, encode(token))
    const record = { id, origin, bytes, key, iv, alias, peer, invitation:row.invitation, fingerprint: pending ? await sha(await sha(token)) : undefined }
    await storage(db => {
      if (!pending) db.delete('pending:' + id)
      return db.put({ ...record, id: pending ? 'pending:' + id : id })
    })
  }
  async function rows(includePending = false) {
    if (native) return (await (await fetch('direct-config.json', options)).json()).map(validate)
    const saved = (await storage(db => db.getAll())).filter(r => includePending || hex(r.id))
    // A damaged entry must not disable other machines or prevent a new pairing.
    const entries = await Promise.allSettled(saved.map(async ({ id, origin, key, bytes, iv, alias, peer, invitation }) => {
      const pending = String(id).startsWith('pending:')
      if (pending) id = id.slice(8)
      const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encode((peer?'WUT2|':'') + id + origin) }, key, bytes)
      return validate({ id, origin, token: new TextDecoder().decode(raw), alias, pending, invitation, peer:peer===true })
    }))
    return entries.filter(entry => entry.status === 'fulfilled').map(entry => entry.value)
  }
  async function directory(row, trace) {
    const start = performance.now()
    if (row.peer) {
      const info = await measure(trace,'discovery',()=>peer(row, { op: 'info' }))
      check(info.id === row.id && info.status === 'Online')
      const summary = { id:row.id, status:'Online', direct:true, peer:true, rtc:false,
        name:row.alias || String(info.name||'Wut').slice(0,48),ping:Math.round(performance.now()-start),
        unbounded:info.unbounded===true,device:(await sha(await sha(row.token))).slice(0,16) }
      if (!native && info.platform==='Android') {
        summary.gameScreens = info.gameScreens === true
        summary.appShare = ['off','control','view','unsupported'].includes(info.appShare) ? info.appShare : 'legacy'
        summary.device = (await sha(row.token)).slice(0,10)
      }
      for (const key of ['sessions','capacity','freeMiB','totalMiB','cores','cpuPercent','swapMiB']) {
        if (Number.isFinite(info[key]) && info[key]>=0) summary[key]=info[key]
      }
      return summary
    }
    await prove(row, trace)
    const response = await measure(trace, 'discovery', async () => {
      const result = await request(row, '/v1/hosts')
      if (result?.hosts?.length !== 1 || result.hosts[0]?.id !== row.id || result.hosts[0].status !== 'Online') problem('response')
      return result
    })
    const h = response.hosts?.[0]
    check(response.hosts.length === 1 && h?.id === row.id && h.status === 'Online' &&
      typeof h.name === 'string' && (h.unbounded === true || (Number.isSafeInteger(h.capacity) && h.capacity >= 0)) &&
      Number.isSafeInteger(h.sessions) && h.sessions >= 0)
    return { ...h, name: row.alias || h.name, device: (await sha(await sha(row.token))).slice(0, 16), direct: true, ping: Math.round(performance.now() - start) }
  }
  let active, verifiedAt = 0
  let retry, retryTimer, proofInFlight
  function clearRetry() {
    clearTimeout(retryTimer)
    retry = undefined
  }
  function renew() {
    if (performance.now() - verifiedAt < 20000) return
    if (!proofInFlight) {
      const row = active
      proofInFlight = prove(row).then(() => {
        if (active === row) verifiedAt = performance.now()
      }).finally(() => { proofInFlight = undefined })
    }
    return proofInFlight
  }
  function savedRows(includePending,trace) {
    return measure(trace, 'storage', async () => {
      try { return await rows(includePending) }
      catch { problem('storage') }
    })
  }
  async function handle({ op, value }, trace) {
    if (!native && op === 'tabIndex') return tabIndex()
    if (!native && ['readTab','writeTab','forgetTab'].includes(op)) return tabRecord(op,value)
    if (op === 'metrics') {
      check(active && value === active.id)
      if (active.peer) return directory(active)
      await renew()
      const result = await request(active, '/v1/hosts')
      check(result.hosts?.length === 1 && result.hosts[0]?.id === active.id)
      return { ...result.hosts[0], name: active.alias || result.hosts[0].name }
    }
    if (op === 'session') {
      check(active && value.host === active.id)
      if (active.peer) return peer(active, value)
      try {
        if (value.op !== 'close') await renew()
        return await measure(trace, value.op, () => request(active, '/v1/session', value))
      } catch (error) { verifiedAt = -Infinity; throw error }
    }
    if (op === 'rename' && !native) return rename(value)
    if (op === 'retry' && !native && retry?.code) {
      return handle({ op: 'pair', value: retry.code }, trace)
    }
    if (op === 'pair' && !native && value?.peerCode) {
      clearRetry()
      return webPair(value,trace)
    }
    const saved = await savedRows(['saved', 'list', 'inspect', 'retry', 'select'].includes(op),trace)
    if ((op === 'sharedApp' || op === 'gameScreens') && !native) {
      const actions = op === 'gameScreens' ? ['list','frame','tap','request'] : ['list','open','input','frame','leave','requestScreen','videoFrames','videoAnchor','videoStop','videoQuality','wpLab']
      check(hex(value?.host) && actions.includes(value.action))
      const row = saved.find(r => !r.pending && r.peer && r.id === value.host)
      check(row && (await sha(row.token)).slice(0,10) === value.device)
      const {device,...body} = value
      return webPeer(row,{...body,op})
    }
    if (op === 'update' && !native && hex(value)) {
      const row = saved.find(r => r.id === value && !r.pending && !r.peer)
      check(row)
      const host = await directory(row)
      check(host.updateAllowed === true && host.sessions === 0 && host.updateState !== 'pending')
      const receipt = await request(row, '/v1/direct/update', { id:row.id, action:'update' })
      check(receipt?.queued === true)
      return true
    }
    if (op === 'saved' && !native) {
      return Promise.all(saved.filter(r => !r.pending || !saved.some(h => !h.pending && h.id === r.id)).map(async row => ({
        id: row.id, name: row.alias || (row.peer ? "Wut" : new URL(row.origin).host), status: 'Unreachable',
        device: (await sha(await sha(row.token))).slice(0, 16)
      })))
    }
    if (op === 'pair' && !native) {
      clearRetry()
      const row = await measure(trace, 'code', () => {
        try {
          check(typeof value === 'string' && /^WUT1\.[A-Za-z0-9_-]{1,1200}$/.test(value))
          const decoded = validate(JSON.parse(atob(value.slice(5).replace(/-/g, '+').replace(/_/g, '/'))))
          check(decoded.protocol === protocol && decoded.scope === 'tabs' && Number.isSafeInteger(decoded.expires))
          return decoded
        } catch { problem('invalid') }
      })
      await measure(trace, 'clock', () => {
        if (row.expires <= Date.now() || row.expires > Date.now() + 660000) problem('expired')
      })
      const previous = saved.find(h => h.id === row.id)
      retry = { code: value }
      retryTimer = setTimeout(clearRetry, row.expires - Date.now())
      const proof = await prove(row, trace)
      const seed = toHex(crypto.getRandomValues(new Uint8Array(32)))
      const grant = { origin: row.origin, id: row.id, alias: previous?.alias,
        token: await sha([protocol, 'grant', row.origin, row.id, row.token, seed].join('|')) }
      // Test real CryptoKey persistence BEFORE spending the invitation. A new
      // host accepts this seed, so a lost response can be recovered on reload.
      await measure(trace, 'storage', async () => {
        try {
          await save(grant, true)
          check((await rows(true)).some(h => h.pending && h.id === grant.id && h.token === grant.token))
        } catch { problem('storage') }
      })
      clearRetry()
      retry = { id: row.id }
      await measure(trace, 'pair', async () => {
        const paired = await request(row, '/v1/direct/pair', { id: row.id, ...(proof.seededGrant ? { seed } : {}) })
        if (paired?.id !== row.id || paired.scope !== 'tabs' || !hex(paired.grant) ||
            (proof.seededGrant && paired.grant !== grant.token)) problem('response')
        grant.token = paired.grant
      })
      await measure(trace, 'grant', async () => {
        try { await save(grant) } catch { retry = { grant }; problem('storage') }
      })
      return directory(grant, trace)
    }
    if (op === 'retry' && !native && retry?.grant) {
      const grant = retry.grant
      await measure(trace, 'grant', async () => {
        try { await save(grant) } catch { problem('storage') }
      })
      retry = { id: grant.id }
      return directory(grant, trace)
    }
    if (op === 'forget' && !native) {
      check(hex(value))
      clearRetry()
      if (active?.id === value) active = undefined
      await storage(db => { db.delete('pending:' + value); return db.delete(value) })
      return true
    }
    const inspect = op === 'inspect' || op === 'retry'
    if (op === 'retry') {
      value = retry?.id
      if (!value) problem('invalid')
    }
    check(op === 'list' || op === 'select' || (inspect && !native && hex(value)))
    const candidates = op === 'list' || value === 'auto' ? saved : saved.filter(r => r.id === value)
    const ids = [...new Set(candidates.map(r => r.id))]
    const selected = new Map()
    const results = await Promise.all(ids.map(async id => {
      // A pending grant never replaces an existing working grant on failure.
      const group = candidates.filter(r => r.id === id).sort((a, b) => Number(b.pending) - Number(a.pending))
      let error
      for (const row of group) {
        try {
          const host = await directory(row, inspect ? trace : undefined)
          if (row.pending) {
            // Promote only the row we actually proved, in one transaction.
            // A concurrent Forget or another pairing must win.
            const fingerprint = await sha(await sha(row.token))
            const candidate = await storage(db => {
              const read = db.get('pending:' + id)
              read.onsuccess = () => {
                if (read.result?.fingerprint === fingerprint) {
                  db.put({ ...read.result, id })
                  db.delete('pending:' + id)
                }
              }
              return read
            })
            if (candidate?.fingerprint !== fingerprint) {
              const current=await storage(db=>db.get(id))
              if (current?.fingerprint!==fingerprint) problem('storage')
            }
          }
          selected.set(id, row)
          return host
        } catch (e) { error = e }
      }
      if (inspect) throw error
      const row = group.at(-1)
      return { id, name: row.alias || (row.peer ? 'Wut' : new URL(row.origin).host), status: 'Unreachable',
        issue: error.issue, reason: error.status === 403 ? 'denied' : error.status === 429 ? 'rate' : error.reason,
        device: (await sha(await sha(row.token))).slice(0, 16) }
    }))
    if (op === 'list') return results
    if (inspect) {
      if (!results.length) problem('invalid')
      return results[0]
    }
    if (!candidates.length) return null
    const best = results.filter(r => r.status === 'Online' && (value !== 'auto' || r.unbounded || r.sessions < r.capacity))
      .sort((a, b) => (a.sessions / (a.capacity || 1) - b.sessions / (b.capacity || 1)) || a.ping - b.ping)[0]
    if (!best && native && results[0]?.issue) throw Object.assign(Error('Peer unavailable'), {
      issue: results[0].issue, reason: results[0].reason
    })
    if (!best) problem(results[0]?.reason || 'busy')
    active = selected.get(best.id)
    verifiedAt = performance.now()
    return best
  }
  if (native) window.WutDirect = (op, value) => handle({ op, value })
  else self.onmessage = async ({ data }) => {
    const trace = data.trace ? step => self.postMessage({ id: data.id, step }) : undefined
    try { self.postMessage({ id: data.id, result: await handle(data, trace) }) }
    catch (e) { self.postMessage({ id: data.id, failed: true, status: e.status, reason: e.reason,
      ...hostError(e.error) }) }
  }
})()
