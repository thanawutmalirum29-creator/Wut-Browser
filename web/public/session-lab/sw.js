// This classic worker owns only /session-lab/ and never caches application navigation.
const scope = new URL('./', self.location.href), database = 'wut-session-lab-v1';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function valid(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value) || JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(['createdAt', 'kind', 'marker', 'schema']) ||
      value.kind !== 'wut-session-lab' || value.schema !== 1 || !uuid.test(value.marker) || !Number.isSafeInteger(value.createdAt) || value.createdAt <= 0) throw new Error('unknown-owned-record');
  return value;
}
async function record(write) {
  const db = await new Promise((resolve, reject) => {
    let absent = false, rejected = false; const r = indexedDB.open(database, 1);
    r.onupgradeneeded = () => { absent = true; r.transaction.abort(); };
    r.onerror = () => absent ? resolve(null) : reject(new Error('unknown-owned-database'));
    r.onblocked = () => { rejected = true; reject(new Error('owned-database-blocked')); };
    r.onsuccess = () => {
      if (rejected) { r.result.close(); return; }
      if (r.result.objectStoreNames.length !== 1 || !r.result.objectStoreNames.contains('records')) { r.result.close(); reject(new Error('unknown-owned-layout')); return; }
      const store = r.result.transaction('records').objectStore('records');
      if (store.keyPath !== null || store.autoIncrement) { r.result.close(); reject(new Error('unknown-owned-layout')); return; }
      r.result.onversionchange = () => r.result.close(); resolve(r.result);
    };
  });
  if (!db) { if (write) throw new Error('missing-owned-database'); return null; }
  try { return await new Promise((resolve, reject) => {
    const tx = db.transaction('records', write ? 'readwrite' : 'readonly'), store = tx.objectStore('records'); let current = null, failure;
    store.get('worker').onsuccess = event => { try { current = valid(event.target.result); if (write) { current = valid(write); store.put(current, 'worker'); } } catch (error) { failure = error; tx.abort(); } };
    tx.oncomplete = () => resolve(current); tx.onabort = () => reject(failure ?? new Error('owned-transaction-failed'));
  }); } finally { db.close(); }
}
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  event.waitUntil((async () => {
    const data = event.data, port = event.ports[0], source = event.source?.id ? await self.clients.get(event.source.id) : null;
    if (!port || !source) return;
    const url = new URL(source.url);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || data?.schema !== 1 || !['inspect', 'claim', 'write'].includes(data.operation) || !uuid.test(data.challenge)) return;
    const receipt = { schema: 1, protocol: 'wut-session-lab-v1', operation: data.operation, challenge: data.challenge };
    try {
      if (data.operation === 'inspect') { port.postMessage({ ...receipt, compatible: true }); return; }
      if (data.operation === 'claim') { await self.clients.claim(); port.postMessage({ ...receipt, claimed: true }); return; }
      const value = valid(data.record); if (!value) throw new Error('missing-write-record'); await record(value); port.postMessage({ ...receipt, committed: true });
    }
    catch { port.postMessage({ ...receipt, committed: false }); }
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // Own navigations use the real network response without caching or reloads.
  // Other application paths and non-navigation requests remain untouched.
  if (event.request.mode === 'navigate' && event.request.method === 'GET' && url.origin === scope.origin &&
      [scope.pathname, scope.pathname + 'index.html'].includes(url.pathname)) { event.respondWith(fetch(event.request)); return; }
  if (event.request.method !== 'GET' || url.origin !== scope.origin || url.pathname !== scope.pathname + 'probe.json' || !uuid.test(url.searchParams.get('challenge') ?? '')) return;
  event.respondWith((async () => {
    try { return new Response(JSON.stringify({ schema: 1, worker: 'wut-session-lab-v1', challenge: url.searchParams.get('challenge'), record: await record() }),
      { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Wut-Session-Lab': '1' } }); }
    catch { return new Response(JSON.stringify({ schema: 1, error: 'owned-worker-record-unavailable' }), { status: 409, headers: { 'Content-Type': 'application/json', 'X-Wut-Session-Lab': '1' } }); }
  })());
});
