'use strict';

// This worker handles only the owned probe endpoint. It makes no remote requests.
const databaseName = 'wut-profile-worker-v1';
const cacheName = 'wut-profile-worker-v1';
const requestPath = '/test/profiles/worker-marker.json';

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function databaseNames() {
  if (typeof indexedDB.databases !== 'function') throw new Error('readonly_worker_idb_inventory_unavailable');
  return (await indexedDB.databases()).map(item => item.name).filter(Boolean);
}
function openDatabase(create) {
  return new Promise((resolve, reject) => {
    const request = create ? indexedDB.open(databaseName, 1) : indexedDB.open(databaseName);
    request.onupgradeneeded = () => {
      if (!create) {
        request.transaction.abort();
        reject(new Error('worker_database_changed_during_readonly_inspection'));
      } else request.result.createObjectStore('markers');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('worker_database_open_failed'));
    request.onblocked = () => reject(new Error('worker_database_open_blocked'));
  });
}
async function databaseAction(mode, value) {
  if (mode === 'readonly' && !(await databaseNames()).includes(databaseName)) return null;
  const database = await openDatabase(mode === 'readwrite');
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('markers', mode);
      const store = transaction.objectStore('markers');
      const request = mode === 'readwrite' ? store.put(value, 'account') : store.get('account');
      let observed = null;
      request.onsuccess = () => { observed = request.result == null ? null : request.result; };
      request.onerror = () => reject(request.error || new Error('worker_database_request_failed'));
      transaction.oncomplete = () => resolve(observed);
      transaction.onabort = () => reject(transaction.error || new Error('worker_database_transaction_aborted'));
      transaction.onerror = () => reject(transaction.error || new Error('worker_database_transaction_failed'));
    });
  } finally { database.close(); }
}

self.addEventListener('message', event => {
  if (!event.data || event.data.type !== 'seed' || !event.ports[0]) return;
  const port = event.ports[0];
  const operationId = event.data.operationId;
  event.waitUntil((async () => {
    try {
      const marker = event.data.marker;
      if (typeof marker !== 'string' || !marker || marker.length > 160) throw new Error('invalid_owned_marker');
      await databaseAction('readwrite', marker);
      await (await caches.open(cacheName)).put(requestPath,
        new Response(marker, {headers: {'Content-Type': 'text/plain'}}));
      port.postMessage({operationId, status: 'seeded'});
    } catch (error) {
      port.postMessage({operationId, status: 'failed', error: String(error)});
    } finally { port.close(); }
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname !== '/test/profiles/probe.json') return;
  event.respondWith((async () => {
    try {
      const cached = await caches.match(requestPath, {cacheName});
      const body = {
        source: 'service-worker',
        version: 1,
        challenge: url.searchParams.get('challenge'),
        indexedMarker: await databaseAction('readonly'),
        cacheMarker: cached ? await cached.text() : null,
      };
      return new Response(JSON.stringify(body), {status: 200, headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Wut-Profile-Worker': '1',
      }});
    } catch (error) {
      return new Response(JSON.stringify({source: 'service-worker', error: String(error)}),
        {status: 500, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    }
  })());
});
