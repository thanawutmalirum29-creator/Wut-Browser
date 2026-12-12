/** An opt-in synthetic storage experiment, not an account/container API. */
export const OWNED = Object.freeze({ database: 'wut-session-lab-v1', store: 'records',
  local: 'wut-session-lab:v1:shared', session: 'wut-session-lab:v1:tab', cookie: 'wut_session_lab_v1',
  cache: 'wut-session-lab-v1', path: new URL('./', import.meta.url).pathname,
  scope: new URL('./', import.meta.url).href, worker: new URL('./sw.js', import.meta.url).href,
  entry: new URL('./marker.json', import.meta.url).href, probe: new URL('./probe.json', import.meta.url).href });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const documentId = crypto.randomUUID();
const fail = code => { throw new Error(code); };
export function validateRecord(value, session = false) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    if (value.length > 1024) fail('owned-record-too-large');
    try { value = JSON.parse(value); } catch { fail('owned-record-unreadable'); }
  }
  const fields = session ? ['createdAt', 'kind', 'marker', 'schema', 'tabId'] : ['createdAt', 'kind', 'marker', 'schema'];
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(fields) || value.kind !== 'wut-session-lab' ||
      value.schema !== 1 || !UUID.test(value.marker) || !Number.isSafeInteger(value.createdAt) || value.createdAt <= 0 ||
      (session && !UUID.test(value.tabId))) fail('owned-record-unknown-or-malformed');
  return value;
}
export const digest = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(v => v.toString(16).padStart(2, '0')).join('');
const observation = async record => record ? { status: 'present', sha256: await digest(record.marker) } : { status: 'absent', sha256: null };
function databaseRecord(value) {
  if (typeof value === 'string') fail('owned-database-record-wire-unknown');
  return validateRecord(value);
}
function openDatabase(create = false) {
  return new Promise((resolve, reject) => {
    let absent = false, rejected = false; const request = indexedDB.open(OWNED.database, 1);
    request.onupgradeneeded = () => {
      if (!create) { absent = true; request.transaction.abort(); }
      else request.result.createObjectStore(OWNED.store);
    };
    request.onerror = () => absent ? resolve(null) : reject(new Error('owned-database-unavailable-or-newer'));
    request.onblocked = () => { rejected = true; reject(new Error('owned-database-blocked')); };
    request.onsuccess = () => {
      const db = request.result;
      if (rejected) { db.close(); return; }
      if (db.version !== 1 || db.objectStoreNames.length !== 1 || !db.objectStoreNames.contains(OWNED.store)) { db.close(); reject(new Error('owned-database-layout-unknown')); return; }
      const store = db.transaction(OWNED.store).objectStore(OWNED.store);
      if (store.keyPath !== null || store.autoIncrement) { db.close(); reject(new Error('owned-database-layout-unknown')); return; }
      db.onversionchange = () => db.close(); resolve(db);
    };
  });
}
async function databaseRecords() {
  const db = await openDatabase(); if (!db) return { shared: null, worker: null };
  try { return await new Promise((resolve, reject) => {
    const tx = db.transaction(OWNED.store), store = tx.objectStore(OWNED.store); let shared, worker;
    store.get('shared').onsuccess = event => { shared = event.target.result; };
    store.get('worker').onsuccess = event => { worker = event.target.result; };
    tx.oncomplete = () => { try { resolve({ shared: databaseRecord(shared), worker: databaseRecord(worker) }); } catch (error) { reject(error); } };
    tx.onabort = () => reject(new Error('owned-database-read-failed'));
  }); } finally { db.close(); }
}
async function changeDatabase(record, reset = false) {
  const db = await openDatabase(!reset); if (!db) return;
  try { await new Promise((resolve, reject) => {
    const tx = db.transaction(OWNED.store, 'readwrite'), store = tx.objectStore(OWNED.store); let failure;
    // Validate the exact owned keys in the same transaction before changing them.
    let pending = 2;
    for (const key of ['shared', 'worker']) store.get(key).onsuccess = event => {
      try { databaseRecord(event.target.result); if (--pending === 0) {
        if (reset) { store.delete('shared'); store.delete('worker'); } else store.put(record, 'shared');
      } } catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = resolve; tx.onabort = () => reject(failure ?? new Error('owned-database-write-failed'));
  }); } finally { db.close(); }
}
function cookieRecord() {
  const values = document.cookie.split(';').map(piece => piece.trim()).filter(piece => piece.startsWith(OWNED.cookie + '='));
  if (values.length > 1) fail('ambiguous-owned-cookie');
  if (!values.length) return null;
  try { return validateRecord(decodeURIComponent(values[0].slice(OWNED.cookie.length + 1))); }
  catch { fail('owned-cookie-unknown-or-malformed'); }
}
async function cacheRecord() {
  if (!await caches.has(OWNED.cache)) return null;
  const response = await (await caches.open(OWNED.cache)).match(OWNED.entry);
  if (!response) return null;
  const reader = response.body?.getReader(); if (!reader) fail('owned-cache-body-missing');
  const chunks = []; let length = 0;
  try { while (true) { const { done, value } = await reader.read(); if (done) break;
    length += value.length; if (length > 1024) { await reader.cancel(); fail('owned-record-too-large'); } chunks.push(value);
  } } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length); let offset = 0; for (const part of chunks) { bytes.set(part, offset); offset += part.length; }
  return validateRecord(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
async function registration() {
  const found = await navigator.serviceWorker.getRegistration(OWNED.scope);
  if (!found || found.scope !== OWNED.scope) return null;
  for (const worker of [found.installing, found.waiting, found.active]) {
    if (worker && worker.scriptURL !== OWNED.worker) fail('owned-worker-identity-unknown');
  }
  return found;
}
const workerSlots = ['installing', 'waiting', 'active'];
function assertWorkerSnapshot(proof) {
  if (!proof) return;
  for (const slot of proof.slots) {
    if (proof.registration[slot.name] !== slot.worker || (slot.worker && (slot.worker.state !== slot.state || slot.worker.scriptURL !== OWNED.worker))) fail('owned-worker-changed-retry');
  }
}
async function inspectRegistration(found) {
  if (!found) return null;
  const proof = { registration: found, slots: workerSlots.map(name => ({ name, worker: found[name], state: found[name]?.state ?? null })) };
  const workers = proof.slots.filter(slot => slot.worker);
  if (!workers.length) fail('owned-worker-not-ready');
  // Read-only nonce/version checks include a waiting or installing replacement.
  // No record write, claim, update, registration or unregister occurs here.
  await Promise.all(workers.map(slot => workerMessage(slot.worker, 'inspect')));
  assertWorkerSnapshot(proof); return proof;
}
async function assertRegistrationBoundary(proof) {
  const current = await registration();
  if (!proof) { if (current) fail('owned-worker-changed-retry'); return; }
  if (!current) fail('owned-worker-changed-retry');
  for (const slot of proof.slots) if (current[slot.name] !== slot.worker) fail('owned-worker-changed-retry');
  assertWorkerSnapshot(proof);
}
function requireAPIs() {
  if (!isSecureContext || !globalThis.indexedDB || !globalThis.caches || !navigator.serviceWorker || !crypto.subtle) fail('required-api-unavailable');
}
async function rawRead() {
  requireAPIs();
  const cookie = cookieRecord(), local = validateRecord(localStorage.getItem(OWNED.local));
  const session = validateRecord(sessionStorage.getItem(OWNED.session), true);
  const [database, cache, workerRegistration] = await Promise.all([databaseRecords(), cacheRecord(), registration()]);
  return { cookie, local, session, database, cache, workerRegistration };
}
async function workerProbe(found) {
  const controller = navigator.serviceWorker.controller, controlling = controller?.scriptURL === OWNED.worker;
  const controllerMatchesActiveRegistration = !!found?.active && controller === found.active;
  const binding = { controlling, controllerPresent: !!controller, controllerMatchesActiveRegistration };
  // Unregister changes later navigation; it does not detach this live document.
  if (!found) return { status: 'absent', sha256: null, registered: false, ...binding };
  if (!controlling || !controllerMatchesActiveRegistration) return { status: 'uncontrolled', sha256: null, registered: true, ...binding };
  const challenge = crypto.randomUUID(), url = new URL(OWNED.probe); url.searchParams.set('challenge', challenge);
  const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok || response.headers.get('X-Wut-Session-Lab') !== '1') fail('worker-probe-not-handled');
  const reply = await response.json();
  if (reply.schema !== 1 || reply.challenge !== challenge || reply.worker !== 'wut-session-lab-v1' || reply.error) fail('worker-probe-invalid');
  const record = validateRecord(reply.record);
  return { ...await observation(record), registered: true, ...binding, challenge, replyChallenge: reply.challenge, handled: true };
}
export function capabilities() {
  return { secureContext: isSecureContext, indexedDB: !!globalThis.indexedDB, cacheStorage: !!globalThis.caches,
    serviceWorker: !!navigator.serviceWorker, webLocks: !!navigator.locks, crypto: !!crypto.subtle };
}
export async function readOwnedMarkers() {
  const raw = await rawRead(), worker = await workerProbe(raw.workerRegistration);
  if (worker.handled && worker.sha256 !== (await observation(raw.database.worker)).sha256) fail('worker-durable-read-disagrees');
  const stores = { cookie: await observation(raw.cookie), localStorage: await observation(raw.local), indexedDB: await observation(raw.database.shared), cacheStorage: await observation(raw.cache), serviceWorker: worker };
  const hashes = Object.values(stores).map(store => store.sha256);
  return { schema: 1, kind: 'wut-session-lab-report', observedAt: new Date().toISOString(), capabilities: capabilities(), stores,
    durableStoresAgree: hashes.every(value => value !== null && value === hashes[0]),
    sessionStorage: { ...await observation(raw.session), tabIdSha256: raw.session ? await digest(raw.session.tabId) : null },
    context: { originSha256: await digest(location.origin), documentId, openerPresent: window.opener !== null,
      displayMode: ['standalone', 'minimal-ui', 'window-controls-overlay', 'fullscreen'].find(mode => matchMedia(`(display-mode: ${mode})`).matches) ?? 'browser',
      legacyStandalone: typeof navigator.standalone === 'boolean' ? navigator.standalone : null,
      installationElsewhere: 'unknown', physicalInstalledSafariTest: 'not_tested' },
    limits: { syntheticMarkersOnly: true, externalAccountsTested: false, installedInstancesIsolationProven: false,
      crossStoreAtomicity: false, sessionStorageAfterProcessDeathGuaranteed: false } };
}
async function ensureWorker(previous) {
  const previousProof = await inspectRegistration(previous); await assertRegistrationBoundary(previousProof);
  const setup = { registeredNow: !previous, initiallyControlling: !!previous?.active && navigator.serviceWorker.controller === previous.active, claimRequested: false, controllingVerified: false };
  const found = previous ?? await navigator.serviceWorker.register(OWNED.worker, { scope: OWNED.scope, updateViaCache: 'none' });
  const deadline = performance.now() + 10000;
  while (performance.now() < deadline) {
    if (found.active?.state === 'activated') {
      const proof = await inspectRegistration(found); await assertRegistrationBoundary(proof);
      if (navigator.serviceWorker.controller === found.active) { setup.controllingVerified = true; return { worker: found.active, setup, proof }; }
      // A previously loaded or newly opened window can be uncontrolled even with
      // an active registration. Only explicit Write requests this owned claim.
      if (!setup.claimRequested) { assertWorkerSnapshot(proof); setup.claimRequested = true; await workerMessage(found.active, 'claim'); }
    }
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  fail('worker-control-timeout');
}
function workerMessage(worker, operation, record = null) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel(), challenge = crypto.randomUUID();
    const finish = (error = null) => { clearTimeout(timer); channel.port1.close(); error ? reject(error) : resolve(); };
    const timer = setTimeout(() => finish(new Error('worker-operation-timeout')), 5000);
    const acknowledgment = { inspect: 'compatible', claim: 'claimed', write: 'committed' }[operation];
    channel.port1.onmessage = event => event.data?.schema === 1 && event.data.protocol === 'wut-session-lab-v1' && event.data.operation === operation && event.data.challenge === challenge && event.data[acknowledgment] === true ? finish() : finish(new Error('worker-protocol-incompatible'));
    worker.postMessage({ schema: 1, operation, challenge, record }, [channel.port2]);
  });
}
const exclusive = task => navigator.locks ? navigator.locks.request('wut-session-lab-v1', task) : task();
export async function writeOwnedMarkers() {
  return exclusive(async () => {
    const before = await rawRead(); // Unknown data blocks all mutations before this point.
    const { worker, setup, proof } = await ensureWorker(before.workerRegistration), record = { kind: 'wut-session-lab', schema: 1, marker: crypto.randomUUID(), createdAt: Date.now() };
    await assertRegistrationBoundary(proof);
    cookieRecord(); validateRecord(localStorage.getItem(OWNED.local)); validateRecord(sessionStorage.getItem(OWNED.session), true);
    document.cookie = `${OWNED.cookie}=${encodeURIComponent(JSON.stringify(record))}; Path=${OWNED.path}; Max-Age=604800; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`;
    localStorage.setItem(OWNED.local, JSON.stringify(record));
    await changeDatabase(record);
    await cacheRecord(); await assertRegistrationBoundary(proof); await (await caches.open(OWNED.cache)).put(OWNED.entry, new Response(JSON.stringify(record), { headers: { 'Content-Type': 'application/json' } }));
    await assertRegistrationBoundary(proof);
    await workerMessage(worker, 'write', record);
    assertWorkerSnapshot(proof);
    sessionStorage.setItem(OWNED.session, JSON.stringify({ ...record, marker: crypto.randomUUID(), tabId: before.session?.tabId ?? crypto.randomUUID() }));
    return { ...await readOwnedMarkers(), workerControlSetup: setup };
  });
}
export async function resetOwnedMarkers() {
  return exclusive(async () => {
    const before = await rawRead();
    const proof = await inspectRegistration(before.workerRegistration); await assertRegistrationBoundary(proof);
    // Exact keys/entry only. Keep the database, cache, unknown entries and other registrations.
    await changeDatabase(null, true);
    cookieRecord(); document.cookie = `${OWNED.cookie}=; Path=${OWNED.path}; Max-Age=0; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`;
    validateRecord(localStorage.getItem(OWNED.local)); localStorage.removeItem(OWNED.local);
    validateRecord(sessionStorage.getItem(OWNED.session), true); sessionStorage.removeItem(OWNED.session);
    await cacheRecord(); if (await caches.has(OWNED.cache)) await (await caches.open(OWNED.cache)).delete(OWNED.entry);
    if (before.workerRegistration) { await assertRegistrationBoundary(proof); await before.workerRegistration.unregister(); }
    return readOwnedMarkers();
  });
}
