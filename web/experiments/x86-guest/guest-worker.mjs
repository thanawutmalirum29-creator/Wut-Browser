import { V86 } from './vendor/libv86.mjs';
import { ASSETS, LIMITS, requestShape, sha256 } from './contract.mjs';

const workerId = crypto.randomUUID();
let identity = null, emulator = null, busy = false, failed = false, backend = null;
let stdout = '', serialLines = 0, latestSnapshot = null;
const code = error => String(error?.message || error).slice(0, 160);
const wait = async predicate => {
  const end = performance.now() + LIMITS.deadlineMs;
  while (!predicate()) { if (failed || performance.now() >= end) throw new Error('guest-control-deadline'); await new Promise(resolve => setTimeout(resolve, 5)); }
};
async function verifiedAsset(asset) {
  const url = new URL(asset.path, import.meta.url);
  if (url.origin !== location.origin) throw new Error('off-origin-asset');
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), LIMITS.deadlineMs);
  let reader;
  try {
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: abort.signal });
    if (response.status !== 200 || response.url !== url.href || response.type !== 'basic') throw new Error('asset-response-rejected');
    const declared = response.headers.get('content-length');
    if (declared !== null && declared !== String(asset.bytes)) throw new Error('asset-length-rejected');
    reader = response.body.getReader(); const bytes = new Uint8Array(asset.bytes); let received = 0;
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      if (received + value.byteLength > bytes.byteLength) throw new Error('asset-too-large');
      bytes.set(value, received); received += value.byteLength;
    }
    if (received !== bytes.byteLength || await sha256(bytes) !== asset.sha256) throw new Error('asset-integrity-rejected');
    return bytes.buffer;
  } finally { clearTimeout(timer); await reader?.cancel().catch(() => {}); abort.abort(); }
}
function observation(request) {
  const running = emulator.is_running();
  return { type: 'result', id: request.id, ...identity, workerId,
    state: running ? 'RUNNING' : 'PAUSED', running, counter: emulator.read_memory(0x500, 1)[0],
    instructions: emulator.get_instruction_counter(), stdout, serialLines, backend,
    wasmSha256: ASSETS[backend].sha256, romSha256: ASSETS.rom.sha256,
    guestMemoryConfiguredBytes: LIMITS.guestMemoryBytes, diskConfiguredBytes: LIMITS.blankDiskBytes,
    networkRelayConfigured: false };
}
async function execute(request) {
  if (request.command === 'boot') {
    if (identity) throw new Error('already-initialized');
    identity = { instanceId: request.instanceId, generation: request.generation };
    const rom = await verifiedAsset(ASSETS.rom), bytes = await verifiedAsset(ASSETS.wasm);
    let module;
    try { module = await WebAssembly.compile(bytes); backend = 'wasm'; }
    catch (error) {
      if (!(error instanceof WebAssembly.CompileError)) throw error;
      module = await WebAssembly.compile(await verifiedAsset(ASSETS.fallback)); backend = 'fallback';
    }
    // Both public binary inputs are verified before CPU instantiation/ROM loading.
    // The zero-filled hda is an owned device fixture, not an OS or boot disk.
    emulator = new V86({ wasm_fn: async imports => new WebAssembly.Instance(module, imports).exports,
      memory_size: LIMITS.guestMemoryBytes, vga_memory_size: LIMITS.vgaMemoryBytes,
      bios: { buffer: rom }, hda: { buffer: new ArrayBuffer(LIMITS.blankDiskBytes) },
      autostart: false, disable_keyboard: true, disable_mouse: true, disable_speaker: true });
    emulator.add_listener('serial0-output-byte', byte => {
      stdout = (stdout + String.fromCharCode(byte)).slice(-LIMITS.stdoutChars);
      if (byte === 10) serialLines++;
    });
    await new Promise(resolve => emulator.add_listener('emulator-ready', resolve));
    await emulator.run(); await wait(() => stdout.includes('WUT-X86 READY\n'));
    if (emulator.read_memory(0x500, 1)[0] !== 0) throw new Error('owned-boot-counter-mismatch');
    return observation(request);
  }
  if (!identity || identity.instanceId !== request.instanceId || identity.generation !== request.generation || !emulator) throw new Error('wrong-runtime-identity');
  if (request.command === 'input') {
    if (!emulator.is_running()) throw new Error('guest-is-paused');
    const expected = serialLines + request.input.length; emulator.serial0_send(request.input); await wait(() => serialLines >= expected);
  } else if (request.command === 'pause') await emulator.stop();
  else if (request.command === 'resume') await emulator.run();
  else if (request.command === 'snapshot') {
    if (emulator.is_running()) throw new Error('pause-before-snapshot');
    const counter = emulator.read_memory(0x500, 1)[0], snapshot = await emulator.save_state();
    if (!(snapshot instanceof ArrayBuffer) || snapshot.byteLength < 1 || snapshot.byteLength > LIMITS.snapshotBytes) throw new Error('snapshot-size-rejected');
    const digest = await sha256(snapshot); latestSnapshot = { sha256: digest, counter };
    return { ...observation(request), snapshot, snapshotSha256: digest };
  } else if (request.command === 'restore') {
    if (emulator.is_running()) throw new Error('pause-before-restore');
    if (!latestSnapshot || request.sha256 !== latestSnapshot.sha256 || await sha256(request.snapshot) !== latestSnapshot.sha256) throw new Error('snapshot-not-produced-by-this-guest');
    await emulator.restore_state(request.snapshot);
    if (emulator.is_running() || emulator.read_memory(0x500, 1)[0] !== latestSnapshot.counter) throw new Error('restored-counter-mismatch');
  }
  return observation(request);
}
self.addEventListener('message', event => {
  let request;
  try { request = requestShape(event.data); }
  catch { return; }
  if (failed) return;
  if (busy) { postMessage({ type: 'error', id: request.id, instanceId: request.instanceId, generation: request.generation, workerId, error: 'guest-operation-pending', fatal: false }); return; }
  busy = true;
  execute(request).then(result => {
    postMessage(result, result.snapshot ? [result.snapshot] : []);
  }).catch(error => {
    // A rejected restore or native emulator fault invalidates this guest. The
    // owner terminates its Worker; no uncertain CPU state is presented as usable.
    failed = true;
    postMessage({ type: 'error', id: request.id, instanceId: request.instanceId, generation: request.generation, workerId, error: code(error), fatal: true });
  }).finally(() => { busy = false; });
});
