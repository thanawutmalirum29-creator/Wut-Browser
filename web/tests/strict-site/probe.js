// All profiles deliberately use identical names and a single origin. No external pages.
const signals = {storage: [], broadcast: [], message: []}
const channel = new BroadcastChannel('owned')
channel.onmessage = event => signals.broadcast.push(event.data)
addEventListener('storage', event => {
  if (event.key === 'signal') signals.storage.push(event.newValue)
})
addEventListener('message', event => {
  if (event.origin === location.origin && event.source === window.child) signals.message.push(event.data)
})
const shared = self.SharedWorker ? new SharedWorker('/worker.js', 'owned') : null
function worker(value = null) {
  if (!shared) return null
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('SharedWorker timeout')), 8000)
    shared.port.onmessage = event => { clearTimeout(timer); resolve(event.data) }
    shared.port.postMessage(value)
  })
}
function indexed(value) {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open('owned', 1)
    db.onupgradeneeded = () => db.result.createObjectStore('rows')
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const tx = db.result.transaction('rows', value ? 'readwrite' : 'readonly')
      const store = tx.objectStore('rows')
      if (value) store.put(value, 'account')
      const read = store.get('account')
      tx.oncomplete = () => { db.result.close(); resolve(read.result ?? null) }
      tx.onabort = () => reject(tx.error)
    }
  })
}
const api = async (path, options) => {
  const response = await fetch(path, options)
  if (!response.ok) throw Error('fixture request failed')
  return response.text()
}
async function seed(value, sw) {
  const before = await read()
  localStorage.owned = value
  sessionStorage.owned = value
  history.pushState({value}, '', '#owned')
  await api('/login', {method: 'POST', body: value})
  await indexed(value)
  await (await caches.open('owned')).put('/entry', new Response(value))
  if (sw) {
    const registration = await navigator.serviceWorker.register('/sw.js?value=' + value, {scope:'/owned-worker/'})
    const limit = Date.now() + 10000
    while (registration.active?.state !== 'activated') {
      if (Date.now() > limit) throw Error('worker activation timeout')
      await new Promise(resolve => setTimeout(resolve, 30))
    }
  }
  await worker(value)
  if (navigator.locks) await new Promise((resolve, reject) => {
    navigator.locks.request('owned', {ifAvailable:true}, lock => {
      if (!lock) return reject(Error('foreign Web Lock'))
      resolve()
      return new Promise(release => { window.releaseLock = release })
    }).catch(reject)
  })
  return before
}
async function read() {
  const registration = await navigator.serviceWorker?.getRegistration('/owned-worker/')
  return {
    auth: await api('/me'), cookieHidden: !document.cookie.includes('owned='),
    local: localStorage.owned ?? null, session: sessionStorage.owned ?? null,
    indexed: await indexed(), cache: await (await caches.match('/entry'))?.text() ?? null,
    serviceWorker: registration ? new URL(registration.active.scriptURL).searchParams.get('value') : null,
    sharedWorker: await worker(), history: history.state?.value ?? null,
    opener: opener !== null, signals, http: await api('/http-cache')
  }
}
window.probe = {read, seed, signals,
  emit(value) { channel.postMessage(value); localStorage.signal = value },
  async available() { return navigator.locks?.request('owned', {ifAvailable:true}, lock => !!lock) },
  async logout() { await api('/logout', {method:'POST'}) },
  async permission() { return (await navigator.permissions.query({name:'geolocation'})).state },
  async popup() {
    window.child = window.open('/popup', '_blank')
    if (!window.child) throw Error('popup unavailable')
  }
}
