self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (new URL(event.request.url).pathname === '/owned-worker/value') {
    event.respondWith(new Response(new URL(self.location.href).searchParams.get('value')))
  }
})
