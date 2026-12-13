/* Generated configuration contains only exact, integrity-checked files from this app build. */
const SHELL = /*__WUT_SHELL__*/ null;
const PREFIX = `wut-web-shell:${SHELL.base}:`;
const CACHE = PREFIX + SHELL.build;
const manifestUrl = new URL(SHELL.base + 'shell-manifest.json', self.location.origin).href;
const urls = new Set(SHELL.assets.map(asset => new URL(asset.path, self.location.origin).href));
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

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.assets.map(asset => new Request(new URL(asset.path, self.location.origin), {
      cache: 'reload', credentials: 'same-origin', redirect: 'error', integrity: asset.integrity,
    })));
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
  const found = await Promise.all([...urls].map(url => caches.match(url, { cacheName: CACHE })));
  return found.every(Boolean);
}
self.addEventListener('message', event => {
  const client = event.source;
  if (!client || client.type !== 'window') return;
  const url = new URL(client.url);
  if (url.origin !== self.location.origin || ![SHELL.base, SHELL.base + 'index.html'].includes(url.pathname)) return;
  if (event.data?.type === 'WUT_SHELL_STATUS') {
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
  if (urls.has(key)) {
    event.respondWith(caches.match(key, { cacheName: CACHE }).then(response => response || fetch(request)));
  } else if ((url.pathname.startsWith(SHELL.base + 'assets/') && /-[A-Za-z0-9_-]{6,}\.(?:js|css|woff2?|svg|png|webp)$/.test(url.pathname)) || localRuntimeAsset(url.pathname) || (request.mode === 'navigate' && localRuntimeEntry(url.pathname))) {
    // Versioned files are served only when an earlier owned manifest names the exact URL.
    // This preserves an already-open Lab's module/Worker version after a manual update.
    event.respondWith(olderAsset(key).then(response => response || fetch(request)));
  }
  // External pages, cookies, arbitrary same-origin routes and user data are never cached here.
});
