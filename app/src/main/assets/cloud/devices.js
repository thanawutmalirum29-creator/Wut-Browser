'use strict'

// Older WebViews support secure random bytes before randomUUID.
function requestUuid() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (b, i) => ([4,6,8,10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0')).join('')
}

// A private signing key can be persisted only by pressing Register device.
// PINs, access tokens and rotating refresh grants stay out of IndexedDB.
const deviceGrants = new Map()
async function deviceKey(origin, op = 'get', key) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('wut-device-v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('keys')
    request.onerror = () => reject()
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('keys', op === 'get' ? 'readonly' : 'readwrite')
      const keys = tx.objectStore('keys')
      const result = op === 'add' ? keys.add(key, origin) : keys[op](origin)
      tx.oncomplete = () => { db.close(); resolve(result.result) }
      tx.onabort = () => { db.close(); reject() }
    }
  })
}
async function registerDevice(origin) {
  let pair = await deviceKey(origin)
  if (!pair) {
    pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign','verify'])
    await deviceKey(origin, 'add', pair)
  }
  const raw = await crypto.subtle.exportKey('spki', pair.publicKey)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw))
  return Array.from(hash, byte => byte.toString(16).padStart(2,'0')).join('')
}
async function deviceLogin(origin, pin) {
  const pair = await deviceKey(origin)
  if (!pair) throw new Error('401')
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  const publicKey = encode(await crypto.subtle.exportKey('spki', pair.publicKey))
  const { nonce } = await post(origin, 'device', null, { action: 'challenge', publicKey })
  const message = new TextEncoder().encode(JSON.stringify([origin, location.origin, nonce]))
  const signature = encode(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, message))
  const grant = await post(origin, 'device', null, { action: 'login', publicKey, nonce, signature, pin })
  const handle = requestUuid()
  deviceGrants.set(handle, { origin, ...grant })
  return handle
}
async function resolveGrant(origin, handle) {
  const grant = deviceGrants.get(handle)
  if (!grant) return handle
  if (origin !== grant.origin) throw new Error('401')
  if (Date.now() >= grant.expiresAt - 30000) {
    if (!grant.pending) grant.pending = post(origin, 'device', null, { action: 'refresh', refresh: grant.refresh, token: grant.token })
      .then(next => Object.assign(grant, next)).finally(() => { grant.pending = null })
    await grant.pending
  }
  return grant.token
}
function bindDevice() {
  const target = () => $('servers').hidden ? location.origin : serverOrigin($('host').value.trim())
  $('useDevice').onchange = () => {
    if ($('useDevice').checked) $('usePin').checked = false
    $('usePin').onchange()
  }
  $('usePin').addEventListener('change', () => {
    if ($('usePin').checked) $('useDevice').checked = false
  })
  $('registerDevice').onclick = async () => {
    try {
      const origin = target()
      const id = await registerDevice(origin)
      $('fingerprint').textContent = t('Have the owner approve this fingerprint for ', 'ให้เจ้าของอนุมัติรหัสอุปกรณ์สำหรับ ') + origin + ' · ' + id
    } catch { $('status').textContent = t('Device key unavailable.', 'ใช้คีย์อุปกรณ์ไม่ได้') }
  }
  $('forgetDevice').onclick = async () => {
    try {
      const origin = target()
      await deviceKey(origin, 'delete')
      for (const [handle, grant] of deviceGrants) if (grant.origin === origin) deviceGrants.delete(handle)
      $('fingerprint').textContent = t('Local key removed. Remove its approval on the host.', 'ลบคีย์จากเครื่องแล้ว โปรดถอนสิทธิ์บนเซิร์ฟเวอร์ด้วย')
    } catch { $('status').textContent = t('Device storage unavailable.', 'เข้าถึงที่เก็บข้อมูลไม่ได้') }
  }
}
