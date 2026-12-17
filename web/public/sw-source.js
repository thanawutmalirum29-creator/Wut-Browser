/* Generated configuration contains only exact, integrity-checked files from this app build. */
const SHELL = /*__WUT_SHELL__*/ null;
const PREFIX = `wut-web-shell:${SHELL.base}:`;
const CACHE = PREFIX + SHELL.build;
const manifestUrl = new URL(SHELL.base + 'shell-manifest.json', self.location.origin).href;
const previewAssets = new Map(SHELL.assets.map(asset => [new URL(asset.path, self.location.origin).href, asset]));
const urls = new Set(previewAssets.keys());
const appEntry = new URL(SHELL.base, self.location.origin).href;
const labEntry = new URL(SHELL.base + 'lab/', self.location.origin).href;
const diagnosticsEntry = new URL(SHELL.base + 'diagnostics/', self.location.origin).href;
const runtimeEntry = new URL(SHELL.base + 'runtime/', self.location.origin).href;
const localRuntimePrefix = SHELL.base + 'local-runtime/';
function localRuntimeEntry(pathname) {
  if (!pathname.startsWith(localRuntimePrefix)) return null;
  const relative = pathname.slice(localRuntimePrefix.length);
  const match = /^([a-f0-9]{24})\/runtime-library(?:\/(?:index\.html)?)?$/.exec(relative);
  return match ? new URL(localRuntimePrefix + match[1] + '/runtime-library/', self.location.origin).href : null;
}
function localRuntimeAsset(pathname) {
  return pathname.startsWith(localRuntimePrefix) && /^[a-f0-9]{24}\/(?:runtime-library|runtime-coordinator|wasi-packages|wasi-preview1)\/(?:[a-z0-9-]+\/)*[a-z0-9.-]+\.(?:mjs|css|json)$/.test(pathname.slice(localRuntimePrefix.length));
}

// The signed/reviewed worker pins both build manifests. Channel switching
// replaces just one selection record, after every staged response is checked.
const stable = SHELL.channels?.stable;
const stableAssets = new Map(stable?.assets.map(asset => [new URL(asset.path, appEntry).href, asset]));
const stableKeys = new Set(stableAssets.keys());
const stableCache = stable && 'wut-web-rollback:' + SHELL.base + ':' + stable.build;
const preferences = 'wut-web-choice:' + SHELL.base;
const preference = new URL('channel-v1',appEntry).href;
let selection, changing = false;
const repairs = new Map(), downloadTimeout = 10000;
let stableRepair;
function selected() {
  if (!stable) return Promise.resolve(false);
  return selection ??= caches.match(preference,{cacheName:preferences})
    .then(async row => !!row && await row.text() === 'stable');
}
async function digest(buffer) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
}
async function verified(bytes, integrity) {
  return 'sha256-' + btoa(String.fromCharCode(...await digest(bytes))) === integrity;
}
async function intact(cache, assets) {
  for (const {path,integrity} of assets) {
    const found = await caches.match(new URL(path,appEntry).href,{cacheName:cache});
    if (!found?.ok || !await verified(await found.arrayBuffer(),integrity)) return false;
  }
  return true;
}
// Recovery is restricted to the worker's pinned manifests. A channel change
// never turns an old request into a request for the new channel's bytes.
async function download(url) {
  const target = new URL(url);
  if (target.origin !== self.location.origin || target.search || target.hash) throw Error('scope');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), downloadTimeout);
  try {
    const response = await fetch(target.href, {cache:'no-store', credentials:'omit', redirect:'error', signal:controller.signal});
    if (response.status !== 200) throw Error('download');
    return {bytes:await response.clone().arrayBuffer(), response};
  } catch (error) { controller.abort(); throw error; }
  finally { clearTimeout(timer); }
}
function repairPreview(key) {
  const asset = previewAssets.get(key), id = CACHE + ':' + key;
  if (!asset || new URL(asset.path, self.location.origin).href !== key) return Promise.reject(Error('scope'));
  if (!repairs.has(id)) {
    const pending = (async () => {
      const cache = await caches.open(CACHE), found = await cache.match(key);
      if (found?.ok && await verified(await found.clone().arrayBuffer(), asset.integrity)) return found;
      const {bytes, response} = await download(key);
      if (!await verified(bytes, asset.integrity)) throw Error('integrity');
      await cache.put(key, response.clone());
      return response;
    })();
    repairs.set(id, pending);
    // Clear rejected repairs too: the next explicit retry may reach a restored origin.
    void pending.then(() => repairs.delete(id), () => repairs.delete(id));
  }
  // A shared download must still provide a distinct consumable body to every request.
  return repairs.get(id).then(response => response.clone());
}
async function populateStable() {
  if (await intact(stableCache,stable.assets)) return;
  const {bytes, response:bundle} = await download(new URL(stable.path,appEntry).href);
  await bundle.body?.cancel();
  if (Array.from(await digest(bytes),n=>n.toString(16).padStart(2,'0')).join('') !== stable.sha256) throw Error('digest');
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  const cache = await caches.open(stableCache);
  const types = {js:'text/javascript',mjs:'text/javascript',css:'text/css',wasm:'application/wasm',
    webmanifest:'application/manifest+json',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2'};
  const policies = new Map();
  for (const {path,integrity} of stable.assets) {
    const url = new URL(path,appEntry);
    if (url.origin !== self.location.origin || url.pathname !== path || !payload[path]) throw Error('scope');
    const data = Uint8Array.from(atob(payload[path]), v=>v.charCodeAt(0));
    if (!await verified(data,integrity)) throw Error('integrity');
    const mime = path.endsWith('/') ? 'text/html; charset=utf-8' : types[path.split('.').pop()];
    if (!mime) throw Error('unsupported');
    // Apply the host deployment's reviewed CSP, including the more restrictive
    // policy for the network worker. Never accept headers from a download.
    const policyKey = path.endsWith('/direct-worker.js') ? url.href : appEntry;
    if (!policies.has(policyKey)) policies.set(policyKey, await repairPreview(policyKey));
    const source = policies.get(policyKey);
    if (!source.headers.has('Content-Security-Policy')) throw Error('policy');
    const headers = new Headers({'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    for (const name of ['Content-Security-Policy','X-Frame-Options','Referrer-Policy','Permissions-Policy']) {
      if (source.headers.has(name)) headers.set(name,source.headers.get(name));
    }
    await cache.put(url.href,new Response(data,{headers}));
  }
  if (!await intact(stableCache,stable.assets)) throw Error('storage');
}
function installStable() {
  if (!stableRepair) {
    const pending = populateStable();
    stableRepair = pending;
    void pending.then(() => { stableRepair = null; }, () => { stableRepair = null; });
  }
  return stableRepair;
}
function unavailable(request) {
  if (request.mode !== 'navigate') return Response.error();
  // A network error response has no reliable iframe load/error event in WebKit.
  // This constant inert document lets the owner show its existing manual retry UI.
  return new Response('<!doctype html><meta charset="utf-8"><title>Wut Browser unavailable</title><p>This Wut Browser page is unavailable. Try again when connected.</p>', {
    status:503, headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-same-origin",
      'Referrer-Policy':'no-referrer'},
  });
}
async function compatible() {
  if (!stable || stable.schema !== SHELL.channels.schema || stable.schema !== 1 || !indexedDB.databases) return false;
  for (const {name,version} of await indexedDB.databases()) {
    const launcher = name === 'wut-web-launcher' || name?.startsWith('wut-web-launcher:profile:');
    const files = name === 'wut-web-local-files';
    if (!launcher && !files && name !== 'wut.direct.v1') continue;
    if (version !== 1) return false;
    const valid = await new Promise(resolve=>{
      const request = indexedDB.open(name);
      request.onupgradeneeded = () => request.transaction.abort();
      request.onblocked = request.onerror = () => resolve(false);
      request.onsuccess = () => {
        const db = request.result;
        const tables = launcher ? ['records'] : files ? ['blobs','bytes','files','games','meta'] : ['hosts'];
        try {
          if (db.version !== 1 || Array.from(db.objectStoreNames).sort().join() !== tables.join()) return resolve(false);
          // The worker never reads keys, grants or game file bytes.
          if (!launcher && !files) return resolve(true);
          const tx = db.transaction(launcher ? ['records'] : ['meta','games','files','blobs'],'readonly');
          tx.oncomplete = () => resolve(true);
          tx.onabort = tx.onerror = () => resolve(false);
          for (const table of tx.objectStoreNames) {
            const read = tx.objectStore(table).openCursor();
            read.onsuccess = () => {
              if (!read.result) return;
              if (read.result.value.schema !== 1) tx.abort();
              else read.result.continue();
            };
          }
        } catch { resolve(false); } finally { db.close(); }
      };
    });
    if (!valid) return false;
  }
  return true;
}
async function choose(client,data) {
  const current = await selected();
  if (data.type === 'WUT_CHANNELS') return {
    // Preserve the two cache and preference keys used by installed clients.
    // The main bundle can itself be a published Stable release.
    releaseChannel:SHELL.channels.releaseChannel,
    active:current ? 'stable' : 'preview', stable:stable?.version, preview:SHELL.channels.version, build:SHELL.build
  };
  if (changing || data.build !== SHELL.build || !stable ||
      !['stable','preview'].includes(data.channel) || (data.channel === 'stable') === current) return {error:'changed'};
  changing = true;
  try {
    const alone = async () => {
      const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
      return windows.length === 1 && windows[0].id === client.id && !self.registration.waiting;
    };
    if (!await alone()) return {error:'busy'};
    if (!await compatible()) return {error:'schema'};
    if (current) {
      if (!await intact(CACHE,SHELL.assets)) return {error:'integrity'};
    } else await installStable();
    if (!await alone()) return {error:'busy'};
    if (!await compatible()) return {error:'schema'};
    const meta = await caches.open(preferences);
    await meta.put(preference,new Response(data.channel));
    selection = Promise.resolve(!current);
    return {ok:true};
  } finally { changing = false; }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Keep verified files in this build's isolated cache after a dropped
    // connection. A retry downloads only missing or corrupted files.
    const cache = await caches.open(CACHE);
    const previous = (await caches.keys()).reverse().find(name =>
      name !== CACHE && name.startsWith(PREFIX) && /^[a-f0-9]{24}$/.test(name.slice(PREFIX.length)));
    const queue = [...previewAssets.entries()];
    async function fetchFiles() {
      while (queue.length) {
        const [url, asset] = queue.shift();
        const staged = await cache.match(url);
        if (staged?.ok && await verified(await staged.arrayBuffer(), asset.integrity)) continue;
        // Reuse unchanged static files only after checking the NEW digest.
        // Refresh documents and the network worker with their current CSP.
        if (previous && /\.(?:css|js|mjs|woff2?|wasm|png|svg|json)$/.test(asset.path) &&
            !asset.path.endsWith('/network/direct-worker.js')) {
          const old = await caches.match(url, {cacheName:previous});
          if (old?.status === 200 && old.url === url && await verified(await old.clone().arrayBuffer(),asset.integrity)) {
            await cache.put(url, old);
            continue;
          }
        }
        await cache.add(new Request(url, {
          cache:'reload', credentials:'same-origin', redirect:'error', integrity:asset.integrity,
        }));
      }
    }
    await Promise.all(Array.from({length:6}, fetchFiles));
    if (await selected()) await installStable();
  })());
  // Updates stay waiting. Activation is requested only by the launcher's explicit UI action.
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Preserve old hashed chunks while old documents remain open. No client is claimed or reloaded.
    if (clients.length === 0) {
      for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
  })());
});
async function ready() {
  const past = await selected();
  const found = await Promise.all([...(past ? stableKeys : urls)].map(url => caches.match(url, { cacheName: past ? stableCache : CACHE })));
  return found.every(Boolean);
}
self.addEventListener('message', event => {
  const client = event.source;
  if (!client || client.type !== 'window') return;
  const url = new URL(client.url);
  if (url.origin !== self.location.origin || ![SHELL.base, SHELL.base + 'index.html'].includes(url.pathname)) return;
  if (SHELL.channels && ['WUT_CHANNELS','WUT_CHOOSE_CHANNEL'].includes(event.data?.type) && event.ports[0]) {
    event.waitUntil(choose(client,event.data).catch(()=>({error:'integrity'})).then(reply=>event.ports[0].postMessage(reply)));
  } else if (event.data?.type === 'WUT_SHELL_STATUS') {
    event.waitUntil(ready().then(value => event.ports[0]?.postMessage({ type: 'WUT_SHELL_STATUS', ready: value, build: SHELL.build })));
  } else if (event.data?.type === 'WUT_ACTIVATE_UPDATE') {
    event.waitUntil(self.skipWaiting());
  }
});
async function olderAsset(url) {
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CACHE) continue;
    const manifest = await caches.match(manifestUrl, { cacheName: name });
    if (!manifest) continue;
    let prior;
    try { prior = await manifest.json(); } catch { continue; }
    if (prior.schema !== 1 || prior.base !== SHELL.base || !Array.isArray(prior.assets) ||
        !prior.assets.some(asset => new URL(asset.path, self.location.origin).href === url)) continue;
    const response = await caches.match(url, { cacheName: name });
    if (response) return response;
  }
  return null;
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  let key = url.href;
  if (request.mode === 'navigate') {
    if ([SHELL.base, SHELL.base + 'index.html'].includes(url.pathname)) key = appEntry;
    else if ([SHELL.base + 'network/', SHELL.base + 'network/unified.html', SHELL.base + 'network/unified'].includes(url.pathname)) key = new URL(SHELL.base + 'network/', self.location.origin).href;
    else if ([SHELL.base + 'lab/', SHELL.base + 'lab', SHELL.base + 'lab/index.html'].includes(url.pathname)) key = labEntry;
    else if ([SHELL.base + 'diagnostics/', SHELL.base + 'diagnostics', SHELL.base + 'diagnostics/index.html'].includes(url.pathname)) key = diagnosticsEntry;
    else if ([SHELL.base + 'runtime/', SHELL.base + 'runtime', SHELL.base + 'runtime/index.html'].includes(url.pathname)) key = runtimeEntry;
    else { key = localRuntimeEntry(url.pathname); if (!key) return; }
  } else if (url.search) return;
  if (urls.has(key) || stableKeys.has(key)) {
    const choice = selected();
    event.respondWith((async()=>{
      const past = await choice, cache = past ? stableCache : CACHE;
      try {
        if (!(past ? stableKeys : urls).has(key)) throw Error('channel');
        let response = await caches.match(key,{cacheName:cache});
        if (!response) {
          if (past) { await installStable(); response = await caches.match(key,{cacheName:cache}); }
          else response = await repairPreview(key);
        }
        if (!response || await selected() !== past) throw Error('channel');
        return response;
      } catch { return unavailable(request); }
    })());
  } else if ((url.pathname.startsWith(SHELL.base + 'assets/') && /-[A-Za-z0-9_-]{6,}\.(?:js|css|woff2?|svg|png|webp)$/.test(url.pathname)) || localRuntimeAsset(url.pathname) || (request.mode === 'navigate' && localRuntimeEntry(url.pathname))) {
    // Versioned files are served only when an earlier owned manifest names the exact URL.
    // This preserves an already-open Lab's module/Worker version after a manual update.
    event.respondWith(olderAsset(key).then(response => response || fetch(request)));
  }
  // External pages, cookies, arbitrary same-origin routes and user data are never cached here.
});
