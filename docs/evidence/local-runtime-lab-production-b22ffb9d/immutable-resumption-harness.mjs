import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A single approved continuation of three unanswered immutable URLs only.
// The original primary-53 pass / immutable timeout report remains FAILED.
assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, '0');
const base = '/workspace/scratch/42faeb953c7a/web-test-tools/lab-production-rebind';
const output = join(base, 'production-b22ffb9d-immutable-resumption');
const dist = '/workspace/shared/wut-lab-main-ci-f99739f/web/raw/16641241867/dist';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const inputs = {
  original: [join(base, 'production-b22ffb9d-first/report.json'), '96ff760babab875e9f647c5e92219c13c7a0c39e2856778c869b6ec866090e78'],
  ci: ['/workspace/shared/wut-lab-main-ci-f99739f/web/all-artifacts-verified.json', '8a62f6fddfbdc5f6fc9b7073f0f2daf4b278204f518e393a44969e92bd584a8f'],
  deployment: ['/workspace/shared/wut-lab-production-b22ffb9d/normalized-production-proof.json', '6c1616f2aa476bd8b17ac0f8c993d24ef56bfee31ef08014b23cd61992040612'],
  preview: ['/workspace/shared/wut-web-lab-preview-aa3ae431/preview-live-report.json', 'dd359914846e10f83cd9a8c275ce7f26bab510ed273948ebdb8f244cb35c4fde'],
};
const read = async ([path, expected]) => { const bytes = await readFile(path); assert.equal(hash(bytes), expected); return JSON.parse(bytes); };
const original = await read(inputs.original), ci = await read(inputs.ci), deployment = await read(inputs.deployment), preview = await read(inputs.preview);
assert.equal(original.status, 'failed'); assert.match(original.error, /TimeoutError/); assert.equal(original.immutableHttp.length, 0);
assert.equal(original.http.length, 53); assert.equal(original.headerChecks.length, 7);
assert.equal(original.headerChecks.filter(value => value.name === 'cache-control').length, 2);
for (const value of original.headerChecks) {
  if (value.name === 'cache-control') {
    assert.equal(value.expectedToken, 'no-cache'); assert(['/sw.js', '/shell-manifest.json'].includes(value.path));
    assert.match(value.actual, /(^|,)\s*no-cache\s*(,|$)/);
  } else assert.equal(value.actual, value.expected);
}
assert.equal(ci.status, 'passed'); assert.equal(ci.workflowConclusion, 'success'); assert.equal(ci.jobsPassed, 5); assert.equal(ci.staticBuildFilesMatchImmutableCandidate, 54);
assert.equal(ci.head, original.source.head); assert.equal(ci.head, deployment.head); assert.equal(deployment.status, 'success'); assert.equal(deployment.environment, 'Production'); assert.equal(deployment.branch, 'main');
assert.equal(deployment.immutableUrl, 'https://b22ffb9d.wut-browser-web.pages.dev/'); assert.equal(deployment.deploymentId, original.deployment.id);
assert.equal(hash(await readFile(deployment.observedEvidence.path)), deployment.observedEvidence.sha256);
assert.equal(preview.shell, ci.build); assert.equal(preview.shell, original.build); assert.equal(preview.distribution.length, 54);
const expected = new Map(preview.distribution.map(value => [value.path, value]));
async function inventory() {
  const files = [];
  async function walk(path, relative = '') {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      assert(!entry.isSymbolicLink()); const name = relative + entry.name;
      if (entry.isDirectory()) await walk(join(path, entry.name), name + '/');
      else { assert(entry.isFile()); const bytes = await readFile(join(path, entry.name)); files.push({ path: name, bytes: bytes.length, sha256: hash(bytes) }); }
    }
  }
  await walk(dist); assert.equal(files.length, 54);
  for (const value of files) assert.deepEqual(value, expected.get(value.path)); return files;
}
const before = await inventory();
for (const previous of original.http) {
  const name = previous.path === '/' ? 'index.html' : previous.path.endsWith('/') ? previous.path.slice(1) + 'index.html' : previous.path.slice(1);
  assert.equal(previous.status, 200); assert.deepEqual([previous.bytes, previous.sha256], [expected.get(name).bytes, expected.get(name).sha256]);
}
await mkdir(output, { recursive: false });
const report = {
  schema: 1, status: 'running', started: new Date().toISOString(),
  scope: 'One scoped continuation of only the three unanswered immutable deployment URLs with the original strict TLS / 20-second deadline. No primary-53 request or browser303 test is repeated. Original timeout remains a failed report.',
  inputs: Object.fromEntries(Object.entries(inputs).map(([name, [path, sha256]]) => [name, { path, sha256 }])),
  source: { head: ci.head, runId: ci.runId, build: ci.build }, deploymentId: deployment.deploymentId,
  originalStatusPreserved: original.status, previouslyObservedPrimaryAssets: original.http.length, previouslyObservedHeaderChecks: original.headerChecks.length,
  distributionBefore: before, http: [], certificateValidationEnabled: true, timeoutMs: 20000,
  harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))), browserRun: false,
  formalReleaseStatus: 'Still awaiting separate per-version long-duration gates; not qualified by these HTTP requests.',
};
try {
  for (const path of ['/', '/shell-manifest.json', '/sw.js']) {
    const target = new URL(path, deployment.immutableUrl); assert.equal(target.origin, 'https://b22ffb9d.wut-browser-web.pages.dev');
    const response = await fetch(target, { redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000) });
    const bytes = Buffer.from(await response.arrayBuffer()), name = path === '/' ? 'index.html' : path.slice(1);
    const row = { path, status: response.status, bytes: bytes.length, sha256: hash(bytes), headers: Object.fromEntries(['content-type', 'content-security-policy', 'cache-control', 'x-content-type-options'].filter(name => response.headers.has(name)).map(name => [name, response.headers.get(name)])) };
    report.http.push(row); assert.equal(row.status, 200); assert.deepEqual([row.bytes, row.sha256], [expected.get(name).bytes, expected.get(name).sha256]);
  }
  assert.equal(report.http.length, 3); report.distributionAfter = await inventory(); assert.deepEqual(report.distributionAfter, before);
  report.status = 'passed'; report.combinedQualification = 'Earlier actual 53 primary responses and 7 header checks plus these 3 actual immutable responses match the same 54-file f1 artifact; this is a combined two-attempt scope, not a rewritten single-run pass.';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); }
finally {
  report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, newImmutableResponses: report.http.length, primaryRequestsRepeated: 0, report: join(output, 'report.json'), ...(report.error ? { error: report.error } : {}) }, null, 2));
  if (report.status !== 'passed') process.exitCode = 1;
}
