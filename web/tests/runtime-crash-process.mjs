import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { lstat, readFile, readlink, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const deadline = async (promise, ms, label) => {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })]); }
  finally { clearTimeout(timer); }
};

// This helper accepts only a ChildProcess created here. It never enumerates PIDs,
// sends a signal to a process group, or reads another browser's profile.
export async function launchOwnedBrowser({ executable, profile, marker, output, label, onEvent }) {
  assert.equal(process.platform, 'linux', 'exact native /proc identity is required');
  assert.ok(Number.isInteger(process.getuid()) && process.getuid() > 0, 'the owned sandboxed browser must run as this non-root test user');
  assert.match(label, /^[a-z][a-z0-9-]{0,40}$/);
  executable = await realpath(executable); profile = await realpath(profile);
  const profileStat = await lstat(profile);
  assert.ok(profileStat.isDirectory() && !profileStat.isSymbolicLink());
  assert.equal(profileStat.uid, process.getuid(), 'only this test user owns the disposable profile');
  assert.equal(await readFile(join(profile, 'wut-crash-owner.json'), 'utf8'), marker);
  const args = [
    '--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--disable-default-apps', '--disable-extensions', '--metrics-recording-only', 'about:blank',
  ];
  assert.ok(!args.some(value => /no-sandbox|disable-setuid-sandbox|disable-namespace-sandbox|disable-seccomp-filter-sandbox|no-zygote-sandbox|single-process|disable-web-security|ignore-certificate|disable-site-isolation/.test(value)), 'no sandbox, origin or TLS validation bypass');
  const record = { label, executable, args, ownerNodePid: process.pid, started: new Date().toISOString(), identities: [], sandbox: null, signals: [], exit: null, disconnected: null, cleanup: [] };
  const emit = (type, value) => onEvent?.({ type, label, at: new Date().toISOString(), ...value });
  const stdout = createWriteStream(join(output, label + '-stdout.log'), { flags: 'wx' });
  const stderr = createWriteStream(join(output, label + '-stderr.log'), { flags: 'wx' });
  const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
  record.pid = child.pid;
  child.stdout.pipe(stdout); child.stderr.pipe(stderr);
  let exited = false, browser = null, launching = true, stderrText = '';
  let resolveExit, resolveClose, rejectEndpoint, resolveEndpoint;
  const exit = new Promise(resolve => { resolveExit = resolve; });
  const closed = new Promise(resolve => { resolveClose = resolve; });
  const endpoint = new Promise((resolve, reject) => { resolveEndpoint = resolve; rejectEndpoint = reject; });
  // Launch failure can arrive before the endpoint await; keep that rejection observed.
  void endpoint.catch(() => {});
  child.once('error', error => { record.spawnError = String(error); rejectEndpoint(error); });
  child.once('exit', (code, signal) => {
    exited = true; record.exit = { code, signal, at: new Date().toISOString() }; emit('native-child-exit', record.exit); resolveExit(record.exit);
    if (launching) rejectEndpoint(new Error('Owned Chromium exited before CDP readiness: ' + JSON.stringify(record.exit)));
  });
  child.once('close', () => resolveClose());
  child.stderr.on('data', chunk => {
    if (!launching) return;
    stderrText += chunk.toString();
    const match = stderrText.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[A-Za-z0-9-]+)/);
    if (match) resolveEndpoint(match[1]);
    if (stderrText.length > 131072) stderrText = stderrText.slice(-131072);
  });

  async function identity(reason) {
    assert.ok(Number.isInteger(child.pid) && child.pid > 1 && child.pid !== process.pid, 'native PID came from this exact ChildProcess');
    assert.equal(exited, false, 'owned child is still alive');
    assert.equal(child.exitCode, null); assert.equal(child.signalCode, null);
    const prefix = '/proc/' + child.pid;
    const [rawStat, actualExe, rawArgv, status, currentMarker] = await Promise.all([
      readFile(prefix + '/stat', 'utf8'), readlink(prefix + '/exe'), readFile(prefix + '/cmdline'),
      readFile(prefix + '/status', 'utf8'), readFile(join(profile, 'wut-crash-owner.json'), 'utf8'),
    ]);
    const fields = rawStat.slice(rawStat.lastIndexOf(')') + 2).trim().split(/\s+/);
    const actual = { reason, at: new Date().toISOString(), pid: child.pid, ppid: Number(fields[1]), startTicks: fields[19], executable: actualExe,
      argv: rawArgv.toString().split('\0').filter(Boolean), uid: Number(status.match(/^Uid:\s+(\d+)/m)?.[1]), profile };
    assert.equal(actual.ppid, process.pid, 'signal target remains a direct child of this harness');
    assert.equal(actual.uid, process.getuid(), 'signal target belongs to this test user');
    assert.equal(actual.executable, executable, 'native executable is exactly the launched binary');
    assert.equal(actual.argv[0], executable); assert.deepEqual(actual.argv.slice(1), args, 'native command line is the exact owned launch');
    assert.equal(actual.argv.filter(value => value.startsWith('--user-data-dir=')).length, 1);
    assert.ok(actual.argv.includes('--user-data-dir=' + profile), 'unique disposable profile remains bound to the child');
    assert.match(actual.startTicks, /^\d+$/); assert.equal(currentMarker, marker, 'owned profile marker is unchanged');
    if (record.identities.length) assert.equal(actual.startTicks, record.identities[0].startTicks, 'PID has not been reused');
    record.identities.push(actual); emit('native-child-identity', actual); return actual;
  }

  async function signal(value, reason) {
    assert.ok(['SIGKILL', 'SIGTERM'].includes(value));
    const proof = await identity(reason);
    // ChildProcess retains this exact native child. No process.kill/PID search.
    assert.equal(child.kill(value), true, 'native child accepted the reviewed signal');
    const sent = { value, reason, pid: child.pid, startTicks: proof.startTicks, at: new Date().toISOString() };
    record.signals.push(sent); emit('native-child-signal', sent);
    const result = await deadline(exit, 15000, 'Owned child did not exit after ' + value);
    await deadline(closed, 15000, 'Owned child streams did not close after ' + value);
    return result;
  }

  // Read Chrome's own renderer sandbox report in this exact disposable native
  // browser, before its context is returned to the product harness. A missing
  // SUID helper bit is not a user-namespace verdict; an unreadable or negative
  // native report is a hard failure, never permission to change launch flags.
  async function verifyNativeSandbox(context) {
    const proof = record.sandbox = { status: 'running', requestedUrl: 'chrome://sandbox/',
      started: new Date().toISOString(), before: await identity('before-native-sandbox-report') };
    let page;
    try {
      page = await context.newPage();
      await page.goto(proof.requestedUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
      await page.locator('#evaluation').waitFor({ state: 'visible', timeout: 10000 });
      proof.observation = await page.evaluate(() => ({ url: location.href, title: document.title,
        evaluation: document.querySelector('#evaluation')?.textContent?.trim() ?? null,
        rows: [...document.querySelectorAll('#sandbox-status tr')].map(row =>
          [...row.children].map(cell => cell.textContent?.trim() ?? '')) }));
      assert.equal(proof.observation.url, proof.requestedUrl, 'the report is Chrome internal UI, not a website fixture');
      for (const [name, expected] of [['Layer 1 Sandbox', 'Namespace'], ['PID namespaces', 'Yes'],
        ['Network namespaces', 'Yes'], ['Seccomp-BPF sandbox', 'Yes']]) {
        const matching = proof.observation.rows.filter(row => row[0] === name);
        assert.equal(matching.length, 1, 'native sandbox report has exactly one ' + name + ' row');
        assert.deepEqual(matching[0], [name, expected], 'native Chrome positively reports ' + name);
      }
      assert.equal(proof.observation.evaluation, 'You are adequately sandboxed.', 'native Chrome reports both sandbox layers adequate');
      proof.after = await identity('after-native-sandbox-report');
      await deadline(page.close(), 5000, 'Native sandbox report page did not close');
      proof.status = 'passed'; proof.finished = new Date().toISOString(); emit('native-sandbox-verified', proof);
    } catch (error) {
      proof.status = 'failed'; proof.error = String(error); proof.finished = new Date().toISOString();
      if (page) proof.finalUrl = page.url();
      emit('native-sandbox-failed', proof); throw error;
    } finally {
      if (page && !page.isClosed()) try { await deadline(page.close(), 5000, 'Native sandbox report page did not close'); }
      catch (error) {
        proof.cleanupError = String(error);
        if (proof.status === 'passed') { proof.status = 'failed'; throw error; }
      }
    }
  }

  async function close() {
    if (!exited) {
      await identity('normal-owned-cleanup');
      if (browser?.isConnected()) {
        try { await deadline((async () => { const session = await browser.newBrowserCDPSession(); await session.send('Browser.close'); })(), 5000, 'Owned CDP Browser.close did not settle'); }
        catch (error) { record.cleanup.push({ operation: 'Browser.close', error: String(error) }); }
        try { await deadline(exit, 10000, 'owned normal close did not finish'); }
        catch (error) { record.cleanup.push({ operation: 'await-normal-exit', error: String(error) }); }
      }
      if (!exited) await signal('SIGTERM', 'owned-cleanup-only');
    }
    if (browser) try { await deadline(browser.close(), 5000, 'Owned Playwright CDP disconnect did not settle'); }
    catch (error) { record.cleanup.push({ operation: 'disconnect-owned-CDP', error: String(error) }); throw error; }
    if (exited) await deadline(closed, 15000, 'Owned child streams did not close during cleanup');
    return record.exit;
  }

  try {
    const endpointUrl = await deadline(endpoint, 20000, 'Owned Chromium did not expose its loopback CDP endpoint');
    const url = new URL(endpointUrl); assert.equal(url.hostname, '127.0.0.1'); assert.equal(url.protocol, 'ws:');
    await identity('native-child-ready');
    browser = await chromium.connectOverCDP(endpointUrl, { timeout: 15000 });
    browser.once('disconnected', () => { record.disconnected = new Date().toISOString(); emit('native-CDP-disconnected', {}); });
    launching = false;
    assert.equal(browser.contexts().length, 1, 'the owned native browser has its one persistent default context');
    record.version = browser.version();
    await verifyNativeSandbox(browser.contexts()[0]);
    return { browser, context: browser.contexts()[0], record, identity, close,
      async crash() {
        assert.equal(browser.isConnected(), true, 'browser is alive immediately before the forced crash');
        const disconnected = new Promise(resolve => browser.once('disconnected', resolve));
        const result = await signal('SIGKILL', 'reviewed-forced-browser-crash');
        assert.equal(result.signal, 'SIGKILL', 'actual OS child exit reports the forced signal'); assert.equal(result.code, null);
        await deadline(disconnected, 15000, 'CDP did not observe the real browser exit');
        assert.equal(browser.isConnected(), false); return result;
      },
    };
  } catch (error) {
    record.launchFailure = String(error); emit('native-launch-failure', { error: String(error), record });
    try { await close(); } catch (cleanupError) { record.cleanup.push({ operation: 'launch-failure-cleanup', error: String(cleanupError) }); }
    error.ownedBrowserRecord = record; throw error;
  }
}
