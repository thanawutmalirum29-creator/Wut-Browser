'use strict';

// This API is restricted to the owned fixture. It never modifies a game page.
// Fixed names and keys are intentional: profile-specific names would hide sharing.
(() => {
  const root = '/test/profiles/';
  const databaseName = 'wut-profile-fixture-v1';
  const cacheName = 'wut-profile-fixture-v1';
  const markerKey = 'wut-profile-marker';
  const sessionKey = 'wut-profile-tab-session';
  const cookieName = 'wut-profile-marker';
  const requestPath = root + 'marker.json';
  const scriptUrl = new URL(root + 'sw.js', location.href).href;
  const scopeUrl = new URL(root, location.href).href;
  const resultElement = document.getElementById('result');
  window.profileDocumentId = crypto.randomUUID();
  document.getElementById('document').textContent = window.profileDocumentId;
  if (new URL(location.href).searchParams.get('popup') === 'owned') document.title = 'Owned independent-session popup';
  document.getElementById('open-popup').addEventListener('click', () => {
    const target = new URL('index.html', location.href);
    target.search = 'popup=owned';
    window.__ownedPopup = window.open(target.href, '_blank');
  });

  // Observe browser-delivered events without preventing defaults or changing touch behavior.
  // The native WebView settings, rather than this fixture, must prevent viewport zoom.
  const touchSurface = document.getElementById('touch-surface');
  let inputEvents = [];
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel',
    'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'dblclick']) {
    touchSurface.addEventListener(type, event => {
      inputEvents.push({type, trusted: event.isTrusted, pointerId: event.pointerId ?? null,
        pointerType: event.pointerType ?? null, touches: event.touches?.length ?? null,
        scale: window.visualViewport?.scale ?? null, time: performance.now()});
      if (inputEvents.length > 300) inputEvents.shift();
    }, {passive: true});
  }
  window.profileInputFixture = {
    reset() { inputEvents = []; },
    read() {
      return {events: inputEvents.slice(), viewportScale: window.visualViewport?.scale ?? null,
        touchAction: getComputedStyle(touchSurface).touchAction,
        defaultPreventedByFixture: false, documentId: window.profileDocumentId};
    },
  };

  function checkedMarker(value) {
    if (typeof value !== 'string' || !value || value.length > 160) throw new Error('invalid_owned_marker');
    return value;
  }
  function pause() { return new Promise(resolve => setTimeout(resolve, 50)); }
  async function boundedFetch(url, options) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try { return await fetch(url, {...options, signal: controller.signal}); }
    finally { clearTimeout(timeout); }
  }
  async function until(description, predicate) {
    const expires = performance.now() + 10000;
    while (performance.now() < expires) {
      const value = await predicate();
      if (value) return value;
      await pause();
    }
    throw new Error(description + '_timed_out');
  }
  async function databaseNames() {
    if (typeof indexedDB.databases !== 'function') throw new Error('readonly_idb_inventory_unavailable');
    return (await indexedDB.databases()).map(item => item.name).filter(Boolean);
  }
  function openDatabase(create) {
    return new Promise((resolve, reject) => {
      const request = create ? indexedDB.open(databaseName, 1) : indexedDB.open(databaseName);
      request.onupgradeneeded = () => {
        if (!create) {
          request.transaction.abort();
          reject(new Error('database_changed_during_readonly_inspection'));
        } else request.result.createObjectStore('markers');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('database_open_failed'));
      request.onblocked = () => reject(new Error('database_open_blocked'));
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
        request.onerror = () => reject(request.error || new Error('database_request_failed'));
        transaction.oncomplete = () => resolve(observed);
        transaction.onabort = () => reject(transaction.error || new Error('database_transaction_aborted'));
        transaction.onerror = () => reject(transaction.error || new Error('database_transaction_failed'));
      });
    } finally { database.close(); }
  }
  async function registration() {
    if (!navigator.serviceWorker) throw new Error('service_workers_unavailable');
    const found = await navigator.serviceWorker.getRegistration(scopeUrl);
    return found && found.scope === scopeUrl ? found : null;
  }
  async function controllerFor(found) {
    return until('owned_worker_controller', () => {
      const controller = navigator.serviceWorker.controller;
      return found.active && found.active.state === 'activated' &&
        controller && controller.scriptURL === scriptUrl ? controller : null;
    });
  }
  async function seedWorker(marker) {
    const found = await navigator.serviceWorker.register(scriptUrl, {scope: root});
    const controller = await controllerFor(found);
    const operationId = crypto.randomUUID();
    await new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timeout = setTimeout(() => {
        channel.port1.close();
        reject(new Error('worker_seed_timed_out'));
      }, 10000);
      channel.port1.onmessage = event => {
        clearTimeout(timeout);
        channel.port1.close();
        if (event.data && event.data.operationId === operationId && event.data.status === 'seeded') resolve();
        else reject(new Error('worker_seed_failed:' + JSON.stringify(event.data)));
      };
      controller.postMessage({type: 'seed', marker, operationId}, [channel.port2]);
    });
  }
  async function readWorker() {
    const found = await registration();
    if (!found) return {
      marker: null,
      evidence: {registered: false, controlling: false, scope: null, scriptUrl: null,
        fetchHandled: false, challenge: null, replyChallenge: null, indexedMarker: null, cacheMarker: null},
    };
    const controller = await controllerFor(found);
    const challenge = crypto.randomUUID();
    const response = await boundedFetch(root + 'probe.json?challenge=' + encodeURIComponent(challenge), {cache: 'no-store'});
    const observed = await response.json();
    if (!response.ok || response.headers.get('X-Wut-Profile-Worker') !== '1' ||
        observed.source !== 'service-worker' || observed.challenge !== challenge ||
        observed.indexedMarker !== observed.cacheMarker) {
      throw new Error('worker_probe_not_verified:' + JSON.stringify(observed));
    }
    return {
      marker: observed.indexedMarker == null ? null : observed.indexedMarker,
      evidence: {registered: true, controlling: true, scope: found.scope, scriptUrl: controller.scriptURL,
        fetchHandled: true, challenge, replyChallenge: observed.challenge,
        indexedMarker: observed.indexedMarker, cacheMarker: observed.cacheMarker},
    };
  }
  function readCookie() {
    const entry = document.cookie.split(';').map(value => value.trim())
      .find(value => value.startsWith(cookieName + '='));
    return entry ? decodeURIComponent(entry.slice(cookieName.length + 1)) : null;
  }
  async function read() {
    // No opens of missing caches, DB creation, registration, or marker writes here.
    const cached = await caches.match(requestPath, {cacheName});
    const worker = await readWorker();
    return {
      cookie: readCookie(),
      local: localStorage.getItem(markerKey),
      indexed: await databaseAction('readonly'),
      cache: cached ? await cached.text() : null,
      serviceWorker: worker.marker,
      session: sessionStorage.getItem(sessionKey),
      documentId: window.profileDocumentId,
      worker: worker.evidence,
    };
  }
  async function inspect() {
    const found = await registration();
    return {
      url: location.href, origin: location.origin, secureContext: isSecureContext,
      documentId: window.profileDocumentId, visibilityState: document.visibilityState,
      databaseNames: await databaseNames(), cacheNames: await caches.keys(),
      workerRegistered: !!found, workerScope: found ? found.scope : null,
      workerControlling: navigator.serviceWorker.controller?.scriptURL === scriptUrl,
      session: sessionStorage.getItem(sessionKey),
      authAvailable: location.hostname === '127.0.0.1',
    };
  }
  async function auth(operation, account) {
    // The bundled appassets fixture never attempts an absent endpoint on the Internet.
    if (location.hostname !== '127.0.0.1') throw new Error('owned_auth_server_unavailable');
    const response = await boundedFetch(root + 'api/' + operation, {
      method: operation === 'whoami' ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {'Content-Type': 'application/json'},
      body: operation === 'whoami' ? undefined : JSON.stringify(account == null ? {} : {account}),
    });
    const observed = await response.json();
    if (!response.ok && response.status !== 401) throw new Error('owned_auth_http_' + response.status);
    return {...observed, httpStatus: response.status,
      httpOnlyCookieHiddenFromDocument: !document.cookie.split(';').some(value => value.trim().startsWith('wut-synthetic-session='))};
  }
  window.profileFixture = {
    async seed(value) {
      const marker = checkedMarker(value);
      localStorage.setItem(markerKey, marker);
      document.cookie = cookieName + '=' + encodeURIComponent(marker) +
        '; Path=' + root + '; Secure; SameSite=Lax; Max-Age=86400';
      await databaseAction('readwrite', marker);
      await (await caches.open(cacheName)).put(requestPath, new Response(marker, {headers: {'Content-Type': 'text/plain'}}));
      await seedWorker(marker);
      const observed = await read();
      resultElement.textContent = JSON.stringify(observed);
      return observed;
    },
    read,
    inspect,
    setSession(value) {
      sessionStorage.setItem(sessionKey, checkedMarker(value));
      return sessionStorage.getItem(sessionKey);
    },
    login: account => auth('login', checkedMarker(account)),
    whoami: () => auth('whoami'),
    logout: () => auth('logout'),
  };
  window.profileFixtureReady = true;
})();
