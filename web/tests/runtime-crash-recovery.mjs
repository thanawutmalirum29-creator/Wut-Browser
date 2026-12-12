import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { appReady, card, frozenBuild, hash, inventory, labReady, libraryRows, observe, packageState, runHello, shellReady, showLab, staticOrigin, wait } from './local-runtime-support.mjs';
import { launchOwnedBrowser } from './runtime-crash-process.mjs';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(process.env.WUT_CRASH_RECOVERY_DIST || join(web, 'dist'));
const output = resolve(process.env.WUT_CRASH_RECOVERY_EVIDENCE || join(web, 'test-results/runtime-crash-recovery'));
assert.equal(process.env.WUT_CRASH_RECOVERY_REVIEWED, '1', 'this destructive-to-own-test-process gate requires its reviewed protocol opt-in');
assert.equal(process.platform, 'linux', 'this gate needs Linux native process identity');
assert.ok(output !== source && !output.startsWith(source + '/'), 'evidence is outside the served product');
await mkdir(dirname(output), { recursive: true }); await mkdir(output); // Refuse reuse, including earlier failed evidence.
const write = (name, value) => writeFile(join(output, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const report = { schema: 1, status: 'running', started: new Date().toISOString(),
  scope: 'One actual SIGKILL of the exact Linux Chromium browser child created by this harness, after acknowledged Library IndexedDB and VFS OPFS writes. Relaunch the same disposable profile at the same loopback origin. New explicit Hello execution is not live heap restoration.',
  notTested: ['OS reboot', 'power loss or hardware flush guarantees', 'crash during an uncommitted write', 'physical iPhone/iPad/Safari', 'external games, cookies, authentication or sockets', 'device memory pressure or performance'],
  source, output, steps: [], processes: [], processEvents: [], contexts: [], errors: [], assertions: 0 };
const inputs = ['tests/runtime-crash-recovery.mjs', 'tests/runtime-crash-process.mjs', 'tests/local-runtime-support.mjs', 'package.json', 'package-lock.json'];
report.sources = Object.fromEntries(await Promise.all(inputs.map(async path => [path, hash(await readFile(join(web, path)))])));
const check = (value, label) => { assert.ok(value, label); report.assertions++; };
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); report.assertions++; };
async function step(name, work) { const value = { name, status: 'running', started: new Date().toISOString() }; report.steps.push(value); console.log(JSON.stringify({ step: name, status: value.status })); await work(); value.status = 'passed'; value.finished = new Date().toISOString(); }
const filePath = 'saves/acknowledged-before-crash.bin';
const bytes = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
const committedNotes = ['โน้ตที่บันทึกก่อน process crash / committed Alpha', 'Independent committed Beta note'];
let profile, marker, host, build, first, second, page, lab, expected, processOneFinished = false;
const ownedProcesses = [];

// Observers delegate exactly to native IndexedDB/Worker methods. They never
// synthesize complete/abort/message events or make an unfinished write complete.
async function observeNativeStorage(context) {
  await context.addInitScript(() => {
    const events = [], transaction = IDBDatabase.prototype.transaction;
    Object.defineProperty(window, '__wutCrashStorage', { value: events });
    IDBDatabase.prototype.transaction = function(...args) {
      const native = Reflect.apply(transaction, this, args);
      const entry = { kind: 'indexeddb', database: this.name, mode: native.mode, stores: [...native.objectStoreNames], durability: native.durability ?? null,
        createdAt: performance.now(), result: 'pending', trusted: null };
      events.push(entry);
      native.addEventListener('complete', event => { entry.result = 'complete'; entry.trusted = event.isTrusted; entry.finishedAt = performance.now(); }, { once: true });
      native.addEventListener('abort', event => { entry.result = 'abort'; entry.trusted = event.isTrusted; entry.finishedAt = performance.now(); entry.error = native.error?.name ?? null; }, { once: true });
      return native;
    };
    const Native = Worker, send = Native.prototype.postMessage, seen = new WeakMap();
    window.__wutCrashFileWorkers = [];
    window.Worker = new Proxy(Native, { construct(target, args) {
      const native = Reflect.construct(target, args), entry = { url: String(args[0]), requests: [], responses: [] };
      seen.set(native, entry); window.__wutCrashFileWorkers.push(entry);
      native.addEventListener('message', event => { const value = event.data;
        if (value && typeof value.id === 'number' && typeof value.ok === 'boolean') entry.responses.push({ id: value.id, ok: value.ok, trusted: event.isTrusted,
          written: value.value?.written ?? null, size: value.value?.size ?? null, sha256: value.value?.sha256 ?? null, method: value.value?.method ?? null });
      }); return native;
    } });
    Native.prototype.postMessage = function(...args) {
      const nativeResult = Reflect.apply(send, this, args), entry = seen.get(this), value = args[0];
      if (entry && value && typeof value.id === 'number' && typeof value.op === 'string') entry.requests.push({ id: value.id, op: value.op, size: value.size ?? null, sha256: value.sha256 ?? null });
      return nativeResult;
    };
    window.__wutCrashDocument = [...crypto.getRandomValues(new Uint32Array(4))].join('-');
  });
}

async function openOwned(label) {
  const result = await launchOwnedBrowser({ executable: process.env.WUT_TEST_CHROMIUM_EXECUTABLE || chromium.executablePath(), profile, marker, output, label,
    onEvent: event => { report.processEvents.push(event); console.log(JSON.stringify({ native: event.type, label: event.label })); } });
  ownedProcesses.push(result); // Register cleanup before any later page/setup operation can fail.
  report.processes.push(result.record);
  const row = { label, pageErrors: [], console: [], offOriginRequests: [] }; report.contexts.push(row);
  await observe(result.context, host.origin, row); await observeNativeStorage(result.context);
  const page = await result.context.newPage(); await page.setViewportSize({ width: 1180, height: 900 });
  equal((await page.goto(host.origin + '/', { waitUntil: 'domcontentloaded' })).status(), 200, 'actual frozen product document responds');
  await appReady(page, '0.2.1'); await shellReady(page, build.manifest.build);
  return { ...result, page, row };
}

// The product's selectionLoading flag is exposed by HTMLFieldSetElement.disabled.
// Playwright's isDisabled(fieldset) is not that native property; use one atomic
// DOM observation, including exact selection identity when one was requested.
const fileIdle = (page, selection = null) => wait(() => page.evaluate(selection => {
  const root = document.querySelector('[data-local-library]'), controls = root?.querySelector('[data-lf-controls]');
  return root?.dataset.state === 'ready' && root.dataset.busy === 'false' && controls instanceof HTMLFieldSetElement && controls.disabled === false &&
    (!selection || root.dataset.selectedGame === selection.gameId && root.querySelector('[data-lf-game-title]')?.textContent === selection.title);
}, selection), 'native local-file controls and exact requested selection ready');
const fileUiSnapshot = page => page.evaluate(() => {
  const root = document.querySelector('[data-local-library]'), controls = root?.querySelector('[data-lf-controls]');
  return root ? { state: root.dataset.state, busy: root.dataset.busy, selectedGame: root.dataset.selectedGame,
    nativeFieldsetDisabled: controls instanceof HTMLFieldSetElement ? controls.disabled : null,
    disabledAttribute: controls?.hasAttribute('disabled') ?? null, title: root.querySelector('[data-lf-game-title]')?.textContent ?? null,
    status: root.querySelector('[data-lf-status]')?.textContent ?? null, result: root.querySelector('[data-lf-status]')?.getAttribute('data-result') ?? null,
    files: [...root.querySelectorAll('[data-lf-file-path]')].map(node => ({ path: node.getAttribute('data-lf-file-path'), revision: node.getAttribute('data-revision') })) } : null;
});
async function showFiles(page) { await page.locator('[data-nav="localFiles"]').click(); await wait(async () => await page.locator('[data-local-library]').getAttribute('data-state') === 'ready', 'real local-file library ready'); await fileIdle(page); }
async function vfsSnapshot(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('wut-web-local-files'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); request.onupgradeneeded = () => { request.transaction.abort(); reject(new Error('expected existing VFS database')); }; });
    try {
      const tables = ['meta', 'games', 'files', 'blobs', 'bytes'];
      return await new Promise((resolve, reject) => { const tx = db.transaction(tables, 'readonly'), result = {};
        for (const name of tables) { const request = tx.objectStore(name).getAll(); request.onsuccess = () => { result[name] = name === 'bytes' ? request.result.map(row => ({ ...row, bytes: [...new Uint8Array(row.bytes)] })) : request.result; }; }
        tx.oncomplete = () => resolve(result); tx.onabort = () => reject(tx.error ?? new Error('readonly VFS transaction aborted'));
      });
    } finally { db.close(); }
  });
}
async function opfsReadback(page, state) {
  return page.evaluate(async ({ header, file }) => {
    let directory = await navigator.storage.getDirectory();
    for (const name of ['wut-local-files-v1', header.libraryId, file.generation]) directory = await directory.getDirectoryHandle(name);
    const nativeFile = await (await directory.getFileHandle(file.blobId)).getFile(), bytes = new Uint8Array(await nativeFile.arrayBuffer());
    const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
    return { libraryId: header.libraryId, generation: file.generation, blobId: file.blobId, size: nativeFile.size, sha256, bytes: [...bytes] };
  }, { header: state.meta[0], file: state.files[0] });
}
async function observation(page, lab) {
  return { parent: await page.evaluate(() => ({ document: __wutCrashDocument, storage: __wutCrashStorage, fileWorkers: __wutCrashFileWorkers, workers: __ownedWorkerObservations })),
    lab: await lab.evaluate(() => ({ document: __wutCrashDocument, storage: __wutCrashStorage, workers: __ownedWorkerObservations })) };
}

try {
  await step('bind the exact qualified production candidate bytes before any browser starts', async () => {
    build = await frozenBuild(source, join(output, 'dist'));
    equal(build.manifest.build, 'f1a18ac265fb3e88b4ef7626', 'this gate applies to the actual f1 Web 0.2.1 shell');
    equal(build.files.length, 54, 'actual f1 distribution has 54 files');
    equal(hash(JSON.stringify(build.files)), '0d99b144a98d332aa0f7e1b17db11f3ef0d43906318c918488be5ce6d05c0d99', 'every exact f1 distribution path/size/hash matches the independently verified release candidate');
    report.distribution = { shell: build.manifest.build, files: build.files, inventorySha256: hash(JSON.stringify(build.files)) };
    await write('source-and-distribution.json', { sources: report.sources, distribution: report.distribution });
    profile = await mkdtemp(join(tmpdir(), 'wut-owned-crash-'));
    marker = JSON.stringify({ schema: 1, owner: 'wut-runtime-crash-recovery', id: randomUUID(), nodePid: process.pid, profile });
    await writeFile(join(profile, 'wut-crash-owner.json'), marker, { flag: 'wx', mode: 0o600 });
    await writeFile(join(output, 'owned-save-input.bin'), bytes, { flag: 'wx' });
    host = await staticOrigin(build); report.origin = host.origin;
  });

  await step('create two definitions and commit their independent notes through the real Lab UI', async () => {
    first = await openOwned('before-crash'); page = first.page;
    await page.locator('[data-nav="settings"]').click(); await page.locator('#language').selectOption('en');
    lab = await showLab(page);
    equal(await libraryRows(lab), [], 'fresh owned profile starts with no definitions');
    for (let index = 0; index < 2; index++) {
      await lab.locator('#new-version').selectOption(index ? '2.0.0' : '1.0.0');
      await lab.locator('#new-label').fill(index ? 'Crash recovery Beta' : 'Crash recovery Alpha'); await lab.locator('#create').click(); await labReady(lab);
      const saved = await libraryRows(lab), row = saved.find(value => value.label.endsWith(index ? 'Beta' : 'Alpha'));
      check(!!row, 'actual UI created the requested definition');
      await card(lab, row.instanceId).locator('.note-input').fill(committedNotes[index]);
      await card(lab, row.instanceId).locator('[data-action="saveNote"]').click(); await labReady(lab);
      equal((await libraryRows(lab)).find(value => value.instanceId === row.instanceId).note, committedNotes[index], 'independent readonly transaction confirms the committed note');
    }
    const saved = await libraryRows(lab); equal(saved.length, 2, 'exactly two definitions'); equal(new Set(saved.map(row => row.profileId)).size, 2, 'real Wut profiles have distinct stored identities');
    await lab.locator('#install-v1').click(); await labReady(lab); equal(await lab.locator('#active-version').innerText(), '1.0.0', 'real pinned Hello v1 installation completed');
    const installed = await packageState(lab); equal(installed.active.version, '1.0.0', 'actual installed package active version');
    equal(await lab.evaluate(() => __ownedWorkerObservations.length), 0, 'creating definitions, notes and installing bytes starts no Hello Worker');
    expected = { rows: saved, installed }; await write('committed-library.json', expected);
  });

  await step('store the owned binary through FileChooser and prove OPFS and metadata acknowledgements', async () => {
    await showFiles(page); await page.locator('[data-lf-new-name]').fill('Owned committed crash fixture'); await page.locator('[data-lf-new-name]').press('Enter'); await fileIdle(page);
    await wait(async () => await page.locator('[data-lf-game-title]').innerText() === 'Owned committed crash fixture', 'owned VFS folder created through UI');
    const selected = page.waitForEvent('filechooser'); await page.locator('[data-lf-file]').click(); const chooser = await selected;
    equal(chooser.isMultiple(), false, 'native chooser is an actual single-file picker'); await chooser.setFiles(join(output, 'owned-save-input.bin'));
    await wait(async () => await page.locator('[data-lf-computed-hash]').innerText() === hash(bytes), 'selected native file bytes hashed by the product');
    await page.locator('[data-lf-path]').fill(filePath); await page.locator('[data-lf-store]').click(); await fileIdle(page);
    equal(await page.locator('[data-lf-status]').getAttribute('data-result'), 'stored', 'UI publishes the completed storage operation');
    const state = await vfsSnapshot(page); equal(state.meta.length, 1, 'one exact native VFS header');
    equal(state.meta[0].backend, 'opfs', 'this gate requires real OPFS; IndexedDB fallback is not relabelled OPFS coverage');
    equal(state.games.length, 1, 'one owned VFS game'); equal(state.files.length, 1, 'one exact stored file'); equal(state.blobs.length, 1, 'one committed immutable blob');
    equal(state.files[0].path, filePath, 'actual saved path'); equal(state.files[0].sha256, hash(bytes), 'committed metadata digest'); equal(state.files[0].size, bytes.length, 'committed metadata byte count');
    equal(state.blobs[0].state, 'live', 'blob is committed, not staged'); equal(state.blobs[0].owner, null, 'committed blob has no pending writer'); equal(state.bytes, [], 'OPFS bytes are not an IndexedDB fallback');
    const actual = await opfsReadback(page, state); equal(Buffer.from(actual.bytes), bytes, 'native OPFS file reread equals every owned input byte'); equal(actual.sha256, hash(bytes), 'native OPFS reread digest');
    lab = await showLab(page); const captured = await observation(page, lab);
    const libraryWrites = captured.lab.storage.filter(row => row.database === 'wut-owned-runtime-library-v1' && row.mode === 'readwrite');
    equal(libraryWrites.length, 4, 'two actual creates and two actual note edits');
    check(libraryWrites.every(row => row.result === 'complete' && row.trusted), 'native trusted complete events acknowledged every Library write');
    const vfsWrites = captured.parent.storage.filter(row => row.database === 'wut-web-local-files' && row.mode === 'readwrite');
    check(vfsWrites.length >= 3, 'actual VFS game, staged bytes and final metadata transactions occurred');
    check(vfsWrites.every(row => row.result === 'complete' && row.trusted && row.durability === 'strict'), 'all actual VFS write transactions completed with requested strict durability');
    const acknowledged = captured.parent.fileWorkers.flatMap(worker => worker.responses).filter(value => value.written === true);
    equal(acknowledged.length, 1, 'one native OPFS Worker write acknowledgement');
    equal({ ok: acknowledged[0].ok, trusted: acknowledged[0].trusted, size: acknowledged[0].size, sha256: acknowledged[0].sha256 }, { ok: true, trusted: true, size: bytes.length, sha256: hash(bytes) }, 'trusted actual Worker acknowledgement binds input bytes');
    check(['sync-access-handle', 'writable-stream'].includes(acknowledged[0].method), 'actual worker reports the native OPFS method used');
    equal(await libraryRows(lab), expected.rows, 'VFS operations preserve both independent Library records');
    // An unsubmitted text draft is intentionally absent from durable expectations.
    await card(lab, expected.rows[0].instanceId).locator('.note-input').fill('UNSAVED draft must not replace the acknowledged note');
    expected.vfs = state; expected.file = actual; expected.documents = { parent: captured.parent.document, lab: captured.lab.document };
    await write('pre-crash-native-observations.json', captured); await write('acknowledged-before-signal.json', expected);
    report.preCrash = { snapshotSha256: hash(JSON.stringify(expected)), nativeOpfsMethod: acknowledged[0].method, libraryWrites: libraryWrites.length, vfsWrites: vfsWrites.length };
  });

  await step('SIGKILL only the exact directly-owned native browser PID after settled commit evidence', async () => {
    check(first.browser.isConnected(), 'first owned browser remains alive before forced exit');
    check(first.context.pages().includes(page) && !page.isClosed(), 'no page or context was gracefully closed to simulate the crash');
    const identity = await first.identity('commit-evidence-ready-for-reviewed-crash'); await write('pre-signal-native-identity.json', identity);
    const actualExit = await first.crash(); processOneFinished = true;
    equal(actualExit.signal, 'SIGKILL', 'native OS exit signal is SIGKILL'); equal(first.record.signals.length, 1, 'exactly one signal was sent to this process');
    equal(first.record.signals[0].value, 'SIGKILL', 'there was no graceful pre-crash signal');
    equal(first.record.cleanup, [], 'there was no pre-crash Browser.close cleanup'); check(!!first.record.disconnected, 'CDP observed browser process disappearance');
    await write('actual-crash.json', first.record);
  });

  await step('relaunch the same profile and verify exact committed IDB/OPFS data with inactive runtime rows', async () => {
    second = await openOwned('after-crash'); page = second.page;
    check(first.record.pid !== second.record.pid || first.record.identities[0].startTicks !== second.record.identities[0].startTicks, 'native process identity changed');
    equal(second.record.identities[0].profile, first.record.identities[0].profile, 'the recovered process uses the same owned profile');
    equal(second.record.executable, first.record.executable, 'the same actual browser binary is used');
    lab = await showLab(page); equal(await libraryRows(lab), expected.rows, 'all exact instance/profile IDs, versions, revisions, labels and saved notes survived the actual forced process exit');
    equal(await packageState(lab), expected.installed, 'committed installed package metadata and exact active bytes survived');
    equal(await lab.evaluate(() => __ownedWorkerObservations.length), 0, 'cold-restored definitions start no Hello Worker');
    for (const row of expected.rows) {
      equal(await card(lab, row.instanceId).getAttribute('data-state'), 'INACTIVE', 'each restored runtime is explicitly inactive');
      equal(JSON.parse(await card(lab, row.instanceId).locator('.receipt').textContent()), { state: 'INACTIVE', jobId: null, worker: null }, 'no old live job or heap is claimed');
      equal(await card(lab, row.instanceId).locator('.note-input').inputValue(), row.note, 'acknowledged note is displayed instead of the unsaved draft');
    }
    check(await page.evaluate(() => __wutCrashDocument) !== expected.documents.parent, 'new native parent Document after actual process exit');
    check(await lab.evaluate(() => __wutCrashDocument) !== expected.documents.lab, 'new native Lab Document after actual process exit');
    await showFiles(page); report.recoveryUiObservations = [{ phase: 'before-selection', state: await fileUiSnapshot(page) }];
    await page.locator('[data-lf-game-id="' + expected.vfs.games[0].gameId + '"]').click();
    report.recoveryUiObservations.push({ phase: 'after-native-click', state: await fileUiSnapshot(page) });
    await fileIdle(page, expected.vfs.games[0]); report.recoveryUiObservations.push({ phase: 'native-selection-ready', state: await fileUiSnapshot(page) });
    // Preserve actual native post-crash data before a presentation assertion can
    // stop the attempt. A missing file is still a failure, never substituted.
    const recovered = await vfsSnapshot(page); await write('recovered-vfs-metadata.json', recovered);
    equal(recovered, expected.vfs, 'all native VFS tables, generations, revisions and blob identities survived exactly');
    const actual = await opfsReadback(page, recovered); await write('recovered-opfs-file.json', actual);
    equal(actual, expected.file, 'same native OPFS blob and every byte survived the forced browser exit');
    await write('recovered-native-data.json', { rows: await libraryRows(lab), installed: await packageState(lab), vfs: recovered, file: actual });
    equal(await page.locator('[data-lf-file-path]').count(), 1, 'actual VFS UI shows the recovered file');
  });

  await step('explicitly run one restored definition in a fresh real Worker and leave the other inactive', async () => {
    lab = await showLab(page); const alpha = expected.rows.find(row => row.version === '1.0.0'), beta = expected.rows.find(row => row.version === '2.0.0');
    const receipt = await runHello(lab, alpha.instanceId); equal(receipt.job.result.status, 'completed', 'manual Run completed actual installed Hello bytes');
    check(typeof receipt.job.result.stdout === 'string' && receipt.job.result.stdout.length > 0, 'real Worker returned owned program stdout');
    const captured = await observation(page, lab); equal(captured.lab.workers.length, 1, 'explicit click creates exactly one fresh native Hello Worker');
    equal(captured.lab.workers[0].terminateCalls, 1, 'completed new Worker terminated exactly once');
    check(captured.lab.workers[0].messages.some(value => value.trusted && value.type === 'result' && value.status === 'completed'), 'trusted native result message observed');
    equal(JSON.parse(await card(lab, beta.instanceId).locator('.receipt').textContent()), { state: 'INACTIVE', jobId: null, worker: null }, 'unselected definition stays inactive');
    equal(await libraryRows(lab), expected.rows, 'new execution preserves exact committed Library data');
    report.explicitResume = receipt; await write('post-recovery-native-observations.json', captured);
    for (const row of report.contexts) { equal(row.pageErrors, [], 'no page errors in ' + row.label); equal(row.offOriginRequests, [], 'no off-origin product requests in ' + row.label); check(!row.console.some(item => item.type === 'error'), 'no console errors in ' + row.label); }
    report.consoleScope = 'All warnings are retained, including native same-origin sandbox advisories; this gate does not assert an empty warning log.';
  });
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.errors.push(String(error?.stack ?? error)); if (error.ownedBrowserRecord) report.processes.push(error.ownedBrowserRecord);
  // Read-only failure diagnostics cannot change the original verdict or count
  // as an assertion. Keep a separate failure for each unavailable observation.
  report.failureDiagnostics = [];
  if (page && !page.isClosed()) {
    for (const [name, read] of [
      ['failure-ui-state.json', () => fileUiSnapshot(page)],
      ...(expected?.vfs ? [['failure-vfs-metadata.json', () => vfsSnapshot(page)]] : []),
    ]) {
      let timer;
      try {
        const value = await Promise.race([read(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('read-only failure diagnostic deadline')), 5000); })]);
        await write(name, value); report.failureDiagnostics.push({ path: name, status: 'captured' });
      } catch (diagnosticError) { report.failureDiagnostics.push({ path: name, status: 'unavailable', error: String(diagnosticError) }); }
      finally { clearTimeout(timer); }
    }
    try { await page.screenshot({ path: join(output, 'failure-ui.png'), timeout: 5000 }); report.failureDiagnostics.push({ path: 'failure-ui.png', status: 'captured' }); }
    catch (diagnosticError) { report.failureDiagnostics.push({ path: 'failure-ui.png', status: 'unavailable', error: String(diagnosticError) }); }
  }
  process.exitCode = 1;
} finally {
  for (const owned of ownedProcesses.toReversed()) try { await owned.close(); } catch (error) { report.status = 'failed'; report.errors.push('owned cleanup: ' + String(error)); process.exitCode = 1; }
  if (profile && report.processes.every(row => row.exit)) { await rm(profile, { recursive: true, force: true }); report.disposableProfileRemoved = true; }
  else report.disposableProfileRemoved = false;
  if (host) { report.requests = host.requests; await host.stop(); }
  try {
    if (build) { equal(await inventory(source), build.files, '54 original source distribution files remain byte-identical'); equal(await inventory(build.snapshot), build.files, '54 served frozen files remain byte-identical'); }
    equal(Object.fromEntries(await Promise.all(inputs.map(async path => [path, hash(await readFile(join(web, path)))]))), report.sources, 'all test/dependency source bytes unchanged during qualification');
  } catch (error) { report.status = 'failed'; report.errors.push(String(error)); process.exitCode = 1; }
  report.actualForcedExitCompleted = processOneFinished;
  report.finished = new Date().toISOString(); await write('report.json', report);
  const payloads = ['source-and-distribution.json', 'committed-library.json', 'pre-crash-native-observations.json', 'acknowledged-before-signal.json', 'pre-signal-native-identity.json', 'actual-crash.json', 'recovered-vfs-metadata.json', 'recovered-opfs-file.json', 'recovered-native-data.json', 'post-recovery-native-observations.json', 'failure-ui-state.json', 'failure-vfs-metadata.json', 'failure-ui.png', 'report.json'];
  const files = []; for (const name of payloads) try { const bytes = await readFile(join(output, name)); files.push({ path: name, bytes: bytes.length, sha256: hash(bytes) }); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await write('manifest.json', { schema: 1, status: report.status, files });
  console.log(JSON.stringify({ status: report.status, assertions: report.assertions, actualForcedExitCompleted: processOneFinished, output }));
}
