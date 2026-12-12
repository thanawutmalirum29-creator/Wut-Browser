'use strict';
// No network interception or remote requests. This verifies registration only.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
