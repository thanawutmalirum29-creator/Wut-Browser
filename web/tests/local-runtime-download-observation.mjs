import assert from 'node:assert/strict';

const chromeSandbox = 'An iframe which has both allow-scripts and allow-same-origin for its sandbox attribute can escape its sandboxing.';
const firefoxPolicy = '[JavaScript Warning: "Content-Security-Policy: Ignoring ‘x-frame-options’ because of ‘frame-ancestors’ directive."]';
const unavailable503 = 'Failed to load resource: the server responded with a status of 503 (Service Unavailable)';
const identities = {
  orbit: { id: 'owned-runtime', sandbox: 'allow-scripts allow-same-origin allow-downloads allow-modals', allow: 'fullscreen; autoplay' },
  library: { id: 'local-runtime-lab', sandbox: 'allow-scripts allow-same-origin', allow: '' },
  downloads: { id: 'local-downloads', sandbox: 'allow-scripts allow-same-origin', allow: '' },
};
const framesOf = page => page.evaluate(() => [...document.querySelectorAll('iframe')].map(frame => {
  let documentUrl = null; try { documentUrl = frame.contentDocument?.URL ?? null; } catch {}
  return { id: frame.id, src: frame.src, sandbox: frame.getAttribute('sandbox') ?? '', allow: frame.getAttribute('allow') ?? '', documentUrl };
}));

// Passive diagnostics only. The shared observer still retains EVERY original
// warning/error; neither browser APIs, security policies nor console are patched.
export function downloadObservation(context, origin, row) {
  row.consoleObservations ??= []; row.framePhases ??= []; row.documentResponses ??= [];
  let phase = null; const pending = new Set();
  const track = promise => { pending.add(promise); void promise.finally(() => pending.delete(promise)); };
  context.on('page', page => {
    page.on('console', message => {
      if (!['warning', 'error'].includes(message.type())) return;
      const entry = { index: row.console.length - 1, type: message.type(), text: message.text(), location: message.location(), pageUrl: page.url(), phase: phase?.name ?? null, at: new Date().toISOString(), frames: null };
      row.consoleObservations.push(entry);
      track(framesOf(page).then(frames => { entry.frames = frames; }, error => { entry.readError = String(error); }));
    });
    page.on('response', response => {
      if (response.request().resourceType() !== 'document') return;
      const entry = { url: response.url(), status: response.status(), fromServiceWorker: response.fromServiceWorker(), phase: phase?.name ?? null, at: new Date().toISOString() };
      row.documentResponses.push(entry);
      track(response.allHeaders().then(headers => { entry.csp = headers['content-security-policy'] ?? null; entry.xFrameOptions = headers['x-frame-options'] ?? null; }, error => { entry.readError = String(error); }));
    });
  });
  return {
    begin(name, kind, build, { expectedStatus = 200 } = {}) {
      assert(identities[kind] && !row.framePhases.some(item => item.name === name), 'one explicit iframe creation per distinct diagnostic phase');
      const path = kind === 'orbit' ? '/runtime/' : '/' + build.files.find(file => file.path.endsWith('/' + (kind === 'library' ? 'runtime-library' : 'download-manager') + '/index.html')).path.replace(/index\.html$/, '');
      const main = build.files.filter(file => /^assets\/main-[^/]+\.js$/.test(file.path)); assert.equal(main.length, 1);
      phase = { name, kind, path, expectedStatus, main: origin + '/' + main[0].path, started: new Date().toISOString(), completed: null, frame: null };
      row.framePhases.push(phase); row.phase = name;
    },
    async complete(page) {
      assert(phase && phase.completed === null, 'complete the actual current iframe creation once');
      const frames = await framesOf(page), identity = identities[phase.kind];
      const matches = frames.filter(frame => frame.id === identity.id); assert.equal(matches.length, 1);
      const frame = matches[0], url = new URL(frame.src);
      assert.equal(url.origin, origin); assert.equal(url.pathname, phase.path);
      assert.equal(frame.sandbox, identity.sandbox); assert.equal(frame.allow, identity.allow);
      assert.equal(frame.documentUrl, frame.src, 'native initialized/error Document belongs to this actual owned iframe');
      if (phase.kind !== 'orbit') assert.equal(url.search, '');
      else { assert.equal(url.searchParams.get('embedded'), '1'); assert(['en', 'th'].includes(url.searchParams.get('lang'))); assert.equal([...url.searchParams].length, 2); }
      phase.frame = frame; phase.completed = new Date().toISOString();
    },
    async flush() { while (pending.size) await Promise.all([...pending]); },
  };
}

// The three advisory families are supported by the preserved native diagnostic
// bd83e312... . Each allowance additionally requires a real owned frame, its
// exact original sandbox/allow attributes, actual response headers and a bounded
// per-creation count. Unknown warnings/errors remain a failure, never ignored.
export function classifyDownloadConsole(row, origin) {
  assert.equal(row.consoleObservations.length, row.console.length, 'all original diagnostics have passive metadata');
  const counts = new Map(), classified = [];
  for (let index = 0; index < row.console.length; index++) {
    const original = row.console[index], event = row.consoleObservations[index];
    assert.deepEqual({ type: event.type, text: event.text }, original); assert.equal(event.index, index);
    const phase = row.framePhases.find(value => value.name === event.phase);
    assert(phase?.completed && phase.frame && !event.readError && Array.isArray(event.frames), 'diagnostic belongs to one completed, passively observed owned iframe creation');
    const identity = identities[phase.kind], native = event.frames.find(frame => frame.id === identity.id && frame.src === phase.frame.src);
    assert(native && native.sandbox === identity.sandbox && native.allow === identity.allow, 'same exact iframe attributes were present when the native diagnostic arrived');
    assert.equal(event.pageUrl, origin + '/');
    const response = row.documentResponses.find(value => value.phase === phase.name && new URL(value.url).origin === origin && new URL(value.url).pathname === phase.path && value.status === phase.expectedStatus && !value.readError);
    assert(response && /(?:^|;)\s*frame-ancestors 'self'(?:\s*;|$)/.test(response.csp ?? '') && response.xFrameOptions === 'SAMEORIGIN', 'real response retained strict owned framing headers');
    let family = null, maximum = 1;
    if (row.engine === 'chromium' && event.type === 'warning' && event.text === chromeSandbox && event.location.url === phase.frame.src) family = 'trusted-owned-sandbox-advisory';
    if (row.engine === 'firefox' && event.type === 'warning') {
      if (event.text === firefoxPolicy && event.location.url === '') family = 'redundant-owned-framing-header-advisory';
      const sandbox = '[JavaScript Warning: "An iframe which has both allow-scripts and allow-same-origin for its sandbox attribute can remove its sandboxing." {file: "' + origin + '/" line: 0}]';
      if (event.text === sandbox && event.location.url === origin + '/' && event.location.lineNumber === 0) family = 'trusted-owned-sandbox-advisory';
      const autoplay = '[JavaScript Warning: "Feature Policy: Skipping unsupported feature name “autoplay”." {file: "' + phase.main + '" line: ' + event.location.lineNumber + '}]';
      if (phase.kind === 'orbit' && event.text === autoplay && event.location.url === phase.main && Number.isInteger(event.location.lineNumber)) { family = 'unsupported-autoplay-policy-advisory'; maximum = 3; }
    }
    // A separate disposable profile deliberately requests one genuine HTTP503.
    // The exact native failure text was previously observed in both engines;
    // this does not permit any product error or other failing resource.
    if (phase.expectedStatus === 503 && ['chromium', 'webkit'].includes(row.engine) && event.type === 'error' && event.text === unavailable503 && event.location.url === phase.frame.src) family = 'expected-owned-initial-http503-negative-control';
    assert(family, 'unexpected console diagnostic: ' + JSON.stringify(event));
    const key = phase.name + ':' + family, count = (counts.get(key) ?? 0) + 1; counts.set(key, count); assert(count <= maximum, 'native diagnostic count exceeds the observed bound for one creation');
    classified.push({ index, phase: phase.name, family, maximumPerCreation: maximum });
  }
  return { status: 'qualified', originalCount: row.console.length, classified, counts: Object.fromEntries(counts), scope: 'Exact native diagnostics retained, not suppressed. Same-origin trusted iframes are not a hostile-code security boundary.' };
}

// Synthetic validator controls, never browser failures or generated native
// diagnostics. Start from this run's actual, fully qualified advisory record;
// change original+metadata together so rejection does not merely rely on a
// mismatched duplicate log. The real row is never mutated.
export function rejectAlteredDownloadDiagnostics(row, origin) {
  const accepted = classifyDownloadConsole(row, origin);
  const index = row.console.findIndex(event => event.type === 'warning');
  if (index < 0) return { status: 'not-observed', scope: 'Synthetic rejection controls require an actual native advisory; none was observed in this engine normal path.', controls: [] };
  const baseline = Object.fromEntries(['engine', 'console', 'consoleObservations', 'framePhases', 'documentResponses'].map(key => [key, row[key]]));
  const actual = accepted.classified.find(value => value.index === index), controls = [];
  const mutations = [
    ['unknown-warning-text', value => { value.console[index].text = value.consoleObservations[index].text = 'Unknown synthetic validator warning'; }],
    ['error-type-is-not-an-advisory', value => { value.console[index].type = value.consoleObservations[index].type = 'error'; }],
    ['extra-family-exceeds-per-creation-bound', value => {
      const current = accepted.counts[actual.phase + ':' + actual.family];
      for (let added = current; added <= actual.maximumPerCreation; added++) {
        const original = structuredClone(value.console[index]), event = structuredClone(value.consoleObservations[index]); event.index = value.console.length;
        value.console.push(original); value.consoleObservations.push(event);
      }
    }],
    ['foreign-parent-url', value => { value.consoleObservations[index].pageUrl = 'https://foreign.invalid/'; }],
    ['foreign-source-url', value => { value.consoleObservations[index].location.url = 'https://foreign.invalid/unowned.js'; }],
    ['wrong-actual-sandbox', value => {
      const event = value.consoleObservations[index], phase = value.framePhases.find(item => item.name === event.phase);
      for (const frame of event.frames) if (frame.src === phase.frame.src) frame.sandbox = 'allow-scripts';
      phase.frame.sandbox = 'allow-scripts';
    }],
    ['missing-actual-framing-headers', value => {
      for (const response of value.documentResponses) if (response.phase === value.consoleObservations[index].phase) { response.csp = null; response.xFrameOptions = null; }
    }],
    ['missing-creation-phase', value => { value.consoleObservations[index].phase = 'never-observed'; }],
  ];
  for (const [name, mutate] of mutations) {
    const altered = structuredClone(baseline); mutate(altered); let rejected = false, reason = null;
    try { classifyDownloadConsole(altered, origin); } catch (error) { rejected = true; reason = String(error.message).slice(0, 240); }
    assert(rejected, 'synthetic classifier negative control accepted: ' + name);
    controls.push({ name, synthetic: true, rejected, reason });
  }
  return { status: 'passed', scope: 'Synthetic validator-only mutations of a real native advisory from this same run; not extra browser error coverage.', actualDiagnosticIndex: index, actualPhase: actual.phase, actualFamily: actual.family, controls };
}
