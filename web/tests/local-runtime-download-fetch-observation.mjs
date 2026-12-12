import assert from 'node:assert/strict';

// Passive native Fetch observation in the exact owned Download Document only.
// No response, callback, timer, argument, receiver or native Promise is replaced.
export async function installDownloadFetchWitness(frame, expectedPath) {
  return frame.evaluate(({ expectedPath, expectedUrl }) => {
    if (location.href !== expectedUrl || location.pathname !== expectedPath || location.search || !document.querySelector('#reopen-manager')) throw new Error('unexpected-owned-download-document');
    if (window.__wutDownloadFetchWitness) throw new Error('download-fetch-witness-already-installed');
    const nativeFetch = window.fetch, entries = [];
    let overflow = false;
    const wrapper = new Proxy(nativeFetch, {
      apply(target, receiver, args) {
        const record = { sequence: entries.length + 1, atMs: performance.now(), documentUrl: location.href };
        if (entries.length < 512) entries.push(record); else overflow = true;
        let result;
        try { result = Reflect.apply(target, receiver, args); }
        catch (error) { record.nativeThrew = String(error?.name ?? error); throw error; }
        // Observe after delegation so input inspection cannot delay the actual
        // native call. Owned product inputs are URL + an ordinary init object.
        try {
          const input = args[0];
          record.url = typeof input === 'string' ? new URL(input, location.href).href : input instanceof URL ? input.href : input instanceof Request ? input.url : null;
          record.method = args[1]?.method ?? (input instanceof Request ? input.method : 'GET');
          record.returnedNativePromise = result instanceof Promise;
        } catch (error) { record.observationError = String(error); }
        return result;
      },
    });
    window.fetch = wrapper;
    Object.defineProperty(window, '__wutDownloadFetchWitness', { value: () => ({
      schema: 1, installed: window.fetch === wrapper, overflow,
      documentUrl: location.href, entries: structuredClone(entries),
    }) });
    return window.__wutDownloadFetchWitness();
  }, { expectedPath, expectedUrl: frame.url() });
}

export async function readDownloadFetchWitness(frame) {
  return frame.evaluate(() => typeof window.__wutDownloadFetchWitness === 'function' ? window.__wutDownloadFetchWitness() : null);
}

export async function captureDownloadBoundary(frame, requests) {
  const observed = await frame.evaluate(() => ({
    fetch: typeof window.__wutDownloadFetchWitness === 'function' ? window.__wutDownloadFetchWitness() : null,
    snapshot: JSON.parse(document.querySelector('#events').textContent),
  }));
  return { hostRequestCount: requests.length, ...observed };
}

// A path alone is never an exemption. These fields are actual native request
// metadata and the exact bytes passed to the owned HTTP response. Author Fetch
// cannot set Sec-Fetch-Dest; any missing/unknown metadata fails this boundary.
export function requireNativeRootScriptRequest(request, script) {
  assert.deepEqual([request.path, request.method, request.range, request.ifRange, request.build, request.status, request.mode],
    ['/sw.js', 'GET', null, null, script.build, 200, null], 'only the exact successful root service-worker script request is attributable');
  assert.deepEqual([request.nativeHeaders?.['service-worker'], request.nativeHeaders?.['sec-fetch-dest'], request.nativeHeaders?.['sec-fetch-mode'], request.nativeHeaders?.['sec-fetch-site']],
    ['script', 'serviceworker', 'same-origin', 'same-origin'], 'native browser service-worker initiator headers are required');
  assert.deepEqual([request.servedBytes, request.servedSha256, request.servedContentType],
    [script.bytes, script.sha256, 'text/javascript'], 'the actual response uses the exact frozen root worker bytes');
  assert.equal(request.serverError, undefined, 'no failed fixture response is attributable');
}

export function qualifyDownloadIdleBoundary({ phase, before, after, requests, script }) {
  assert.ok(['close', 'reopen'].includes(phase));
  for (const value of [before, after]) {
    assert.ok(value.fetch?.installed && !value.fetch.overflow, 'the live native Fetch witness must remain installed');
    assert.deepEqual([value.snapshot.active, value.snapshot.entries], [null, []], 'no queued or active manager work');
    assert.ok(Number.isSafeInteger(value.hostRequestCount) && value.hostRequestCount >= 0 && value.hostRequestCount <= requests.length);
  }
  assert.deepEqual(after.fetch, before.fetch, 'close/reopen must make zero additional actual owned-document Fetch calls, including cache hits');
  if (phase === 'close') {
    assert.deepEqual([before.snapshot.closed, after.snapshot.closed], [false, true], 'actual close transition completed');
    assert.deepEqual(after.snapshot.events.slice(0, before.snapshot.events.length), before.snapshot.events, 'existing manager event history is retained');
    assert.deepEqual(after.snapshot.events.slice(before.snapshot.events.length).map(event => event.type), ['closed'], 'close admits no new work or fetch-started event');
  } else {
    assert.deepEqual([before.snapshot.closed, after.snapshot.closed], [true, false], 'explicit reopen creates an inactive manager');
    assert.deepEqual(after.snapshot.events, [], 'reopen performs no admission, queueing or fetch-started event');
  }
  assert.ok(after.hostRequestCount >= before.hostRequestCount);
  const added = requests.slice(before.hostRequestCount, after.hostRequestCount);
  for (let index = 0; index < added.length; index++) {
    assert.equal(added[index].sequence, before.hostRequestCount + index + 1, 'complete contiguous server ledger retained');
    requireNativeRootScriptRequest(added[index], script);
  }
  return { status: 'passed', phase, completeServerCounts: [before.hostRequestCount, after.hostRequestCount],
    exactUnchangedFrameFetchCount: after.fetch.entries.length, attributedNativeRootScriptRequests: structuredClone(added) };
}

export function rejectAlteredRootScriptMetadata(actual, script) {
  requireNativeRootScriptRequest(actual, script);
  const cases = [
    ['missing-native-service-worker-header', value => { delete value.nativeHeaders['service-worker']; }],
    ['author-fetch-destination', value => { value.nativeHeaders['sec-fetch-dest'] = 'empty'; }],
    ['other-path', value => { value.path = '/other-owned-resource.json'; }],
    ['other-method', value => { value.method = 'POST'; }],
    ['failed-response', value => { value.status = 503; }],
    ['other-build', value => { value.build = 'different-owned-build'; }],
    ['changed-response-hash', value => { value.servedSha256 = '0'.repeat(64); }],
    ['changed-response-size', value => { value.servedBytes++; }],
  ];
  const controls = cases.map(([name, mutate]) => {
    const modified = structuredClone(actual); mutate(modified);
    assert.throws(() => requireNativeRootScriptRequest(modified, script), undefined, name);
    return { name, rejected: true, syntheticInput: true };
  });
  return { status: 'passed', actualNativePositive: structuredClone(actual), controls,
    scope: 'Modified-input classifier controls only; no generated browser traffic or game cases.' };
}
