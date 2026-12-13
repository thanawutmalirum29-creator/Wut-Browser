'use strict';

// This JavaScript belongs only to the bundled fixture. Wut Browser injects none of it into games.
window.fixtureInstanceId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
window.fixtureState = {ticks: 0, frameCount: 0};
const $ = id => document.getElementById(id);
const report = (id, value) => { $(id).textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2); };
report('instance', window.fixtureInstanceId);
const visibility = () => report('visibility', document.visibilityState);
const viewport = () => report('viewport', innerWidth + ' × ' + innerHeight);
visibility(); viewport();
document.addEventListener('visibilitychange', visibility);
window.addEventListener('resize', viewport);
setInterval(() => { window.fixtureState.ticks++; report('ticks', window.fixtureState.ticks); }, 250);

const glCanvas = document.createElement('canvas');
const gl = glCanvas.getContext('webgl2') || glCanvas.getContext('webgl');
report('webgl', gl ? 'Context created successfully (renderer capability only)' : 'Unavailable');
if (gl) { const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); }
const canvas = $('canvas'), context = canvas.getContext('2d');
let animate = true, nextDraw = 0, frameLimit = 0;
window.addEventListener('message', event => {
  if (event.source && event.source !== window) return;
  let limits;
  try { limits = JSON.parse(event.data); } catch { return; }
  if (limits?.type !== 'wut-local-performance' || limits.schema !== 1 ||
      !Number.isInteger(limits.height) || limits.height < 0 || !Number.isInteger(limits.fps) ||
      limits.fps < 0 || limits.fps > 60) return;
  const side = Math.min(limits.height || 160, 160);
  canvas.height = side;
  canvas.width = side * 4;
  context.setTransform(side / 160, 0, 0, side / 160, 0, 0);
  frameLimit = limits.fps;
  nextDraw = 0;
  window.fixtureState.limits = limits;
});
function frame(timestamp) {
  if (animate && context && timestamp >= nextDraw) {
    const interval = frameLimit ? 1000 / frameLimit : 0;
    nextDraw = (timestamp - nextDraw >= interval ? timestamp : nextDraw) + interval;
    window.fixtureState.frameCount++;
    context.fillStyle = '#0b0a13'; context.fillRect(0, 0, 640, 160);
    context.fillStyle = '#aa8dff'; context.fillRect((timestamp / 8) % (640 - 48), 52, 48, 56);
    if (window.fixtureState.frameCount % 15 === 0) report('frames', window.fixtureState.frameCount);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
$('animate').onclick = () => { animate = !animate; $('animate').textContent = animate ? 'Pause local animation' : 'Resume local animation'; };

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('wut-fixture', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('markers');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function databaseAction(mode, action) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('markers', mode);
      const request = action(transaction.objectStore('markers'));
      let value;
      request.onsuccess = () => { value = request.result; };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(value);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
    });
  } finally { db.close(); }
}

window.fixtureStorage = {
  async write(value) {
    value = String(value).slice(0, 80);
    localStorage.setItem('wut-marker', value);
    document.cookie = 'wut-marker=' + encodeURIComponent(value) + '; Path=/; Secure; SameSite=Lax; Max-Age=86400';
    await databaseAction('readwrite', store => store.put(value, 'marker'));
    const cache = await caches.open('wut-fixture');
    await cache.put('/test/marker', new Response(value, {headers: {'Content-Type': 'text/plain'}}));
    return this.read();
  },
  async read() {
    const cookie = document.cookie.split('; ').find(item => item.startsWith('wut-marker='));
    // A read must not create a missing cache: preflight diagnostics need to distinguish
    // a missing named cache from a missing response inside an existing cache.
    const response = await caches.match('/test/marker', {cacheName: 'wut-fixture'});
    return {
      local: localStorage.getItem('wut-marker'),
      cookie: cookie ? decodeURIComponent(cookie.slice('wut-marker='.length)) : null,
      indexed: (await databaseAction('readonly', store => store.get('marker'))) ?? null,
      cache: response ? await response.text() : null,
    };
  },
  async inspect() {
    // Public, read-only observations of this owned fixture. These are not a disk-flush API.
    const cacheNames = await caches.keys();
    return {
      url: location.href,
      origin: location.origin,
      secureContext: isSecureContext,
      visibilityState: document.visibilityState,
      cacheName: 'wut-fixture',
      cacheExists: cacheNames.includes('wut-fixture'),
      cacheNames,
      markerRequestUrl: new URL('/test/marker', location.href).href,
    };
  },
  async clear() {
    localStorage.removeItem('wut-marker');
    document.cookie = 'wut-marker=; Path=/; Secure; SameSite=Lax; Max-Age=0';
    await databaseAction('readwrite', store => store.delete('marker'));
    await caches.delete('wut-fixture');
    return this.read();
  },
};
for (const operation of ['write', 'read', 'clear']) $('' + operation).onclick = async () => {
  try { report('storage', await window.fixtureStorage[operation]($('marker').value)); }
  catch (error) { report('storage', error.name + ': ' + error.message); }
};
$('popup').onclick = () => {
  const child = window.open('popup.html', '_blank');
  report('features', child ? 'Popup requested. It should use this profile.' : 'Popup blocked or unsupported by this engine.');
};
$('upload').onchange = () => report('file-result', [...$('upload').files].map(file => file.name + ' (' + file.size + ' bytes)').join('\n') || 'No file selected.');
$('service-worker').onclick = async () => {
  try {
    const registration = await navigator.serviceWorker.register('sw.js', {scope: '/test/'});
    report('features', 'Service worker registered: ' + registration.scope);
  } catch (error) { report('features', 'Service worker: ' + error.name + ': ' + error.message); }
};
let audioContext, oscillator;
$('audio').onclick = async () => {
  if (oscillator) {
    oscillator.stop(); oscillator = null;
    await audioContext.close(); audioContext = null;
    $('audio').textContent = 'Play test tone'; return;
  }
  try {
    audioContext = new AudioContext(); await audioContext.resume();
    oscillator = audioContext.createOscillator(); oscillator.frequency.value = 440;
    const gain = audioContext.createGain(); gain.gain.value = 0.025;
    oscillator.connect(gain); gain.connect(audioContext.destination); oscillator.start();
    $('audio').textContent = 'Stop test tone'; report('features', 'Quiet test tone playing. Use the browser tab mute command.');
  } catch (error) { report('features', error.name + ': ' + error.message); }
};
$('fullscreen').onclick = async () => {
  try { await document.documentElement.requestFullscreen(); }
  catch (error) { report('features', 'Fullscreen: ' + error.name + ': ' + error.message); }
};
for (const kind of ['camera', 'microphone']) $(kind).onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({video: kind === 'camera', audio: kind === 'microphone'});
    stream.getTracks().forEach(track => track.stop());
    report('permissions', kind + ' granted. Tracks immediately stopped.');
  } catch (error) { report('permissions', kind + ': ' + error.name + ': ' + error.message); }
};
$('location').onclick = () => navigator.geolocation.getCurrentPosition(
  () => report('permissions', 'Location granted. Coordinates are intentionally not displayed or saved.'),
  error => report('permissions', 'Location: ' + error.code + ' ' + error.message),
  {timeout: 10000, maximumAge: 0}
);
$('socket').onclick = () => {
  try {
    const url = new URL($('socket-url').value);
    if (url.protocol !== 'wss:' || !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Only secure loopback echo servers are allowed.');
    const socket = new WebSocket(url.href);
    const timeout = setTimeout(() => { socket.close(); report('socket-result', 'Timed out after 10 seconds.'); }, 10000);
    socket.onopen = () => socket.send('wut-fixture-echo');
    socket.onmessage = event => { clearTimeout(timeout); report('socket-result', 'Received: ' + String(event.data).slice(0, 100)); socket.close(); };
    socket.onerror = () => { clearTimeout(timeout); report('socket-result', 'Connection failed. A valid trusted certificate and reachable local echo server are required.'); };
  } catch (error) { report('socket-result', error.message); }
};
