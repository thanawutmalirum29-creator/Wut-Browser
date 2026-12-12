import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// HTTP/file verification only. No browser launch or repeated UI qualification.
const options = {};
for (let i = 2; i < process.argv.length; i += 2) {
  assert(['--ci-dist', '--ci-receipt', '--deployment-proof', '--output'].includes(process.argv[i]) && process.argv[i + 1], 'supported explicit argument');
  options[process.argv[i].slice(2)] = process.argv[i + 1];
}
for (const key of ['ci-dist', 'ci-receipt', 'deployment-proof', 'output']) assert(options[key], key + ' required');
assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, '0', 'TLS certificate validation remains enabled');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const dist = resolve(options['ci-dist']), output = resolve(options.output);
assert(output !== dist && !output.startsWith(dist + sep), 'evidence remains outside immutable distribution');
const previewPath = '/workspace/shared/wut-web-lab-preview-aa3ae431/preview-live-report.json';
const priorBytes = await readFile(previewPath), prior = JSON.parse(priorBytes);
assert.equal(hash(priorBytes), 'dd359914846e10f83cd9a8c275ce7f26bab510ed273948ebdb8f244cb35c4fde');
assert.equal(prior.status, 'passed'); assert.equal(prior.assertions, 303);
assert.equal(prior.shell, 'f1a18ac265fb3e88b4ef7626'); assert.equal(prior.closure, '62e7a3003097312cd1a949e0');
const ciBytes = await readFile(resolve(options['ci-receipt'])), ci = JSON.parse(ciBytes);
const deploymentBytes = await readFile(resolve(options['deployment-proof'])), deployment = JSON.parse(deploymentBytes);
assert.equal(ci.status, 'passed'); assert.equal(ci.workflowStatus, 'completed'); assert.equal(ci.workflowConclusion, 'success');
assert.equal(ci.jobsPassed, 5); assert.equal(ci.staticBuildFilesMatchImmutableCandidate, 54); assert.equal(ci.build, prior.shell);
assert(ci.rawSuiteReportsVerified >= 37 && ci.artifactDigestsVerified === 5, 'actual main artifact/raw gate verified');
assert.match(ci.head, /^[a-f0-9]{40}$/); assert(Number.isSafeInteger(ci.runId) && ci.runId > 0);
assert.equal(deployment.status, 'success'); assert.equal(deployment.environment, 'Production'); assert.equal(deployment.branch, 'main');
assert.equal(deployment.head, ci.head, 'actual Production and verified main CI refer to the same source');
assert.match(deployment.deploymentId, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
assert.equal(deployment.observedBy, 'root'); assert.match(deployment.observedEvidence?.sha256 ?? '', /^[a-f0-9]{64}$/);
const observedBytes = await readFile(resolve(deployment.observedEvidence.path));
assert.equal(hash(observedBytes), deployment.observedEvidence.sha256, 'referenced actual deployment observation is preserved byte-exact');
const primary = new URL(deployment.primaryUrl), immutable = new URL(deployment.immutableUrl);
for (const url of [primary, immutable]) assert(url.protocol === 'https:' && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash);
assert.equal(primary.origin, 'https://wut-browser-web.pages.dev');
assert.equal(immutable.origin, 'https://' + deployment.deploymentId.slice(0, 8) + '.wut-browser-web.pages.dev');
const report = {
  schema: 1, status: 'running', started: new Date().toISOString(),
  scope: 'Strict HTTPS byte/header rebind of an actually observed Production deployment to the verified exact-main CI distribution and earlier immutable Preview. No new browser/UI test run, authentication, physical-device, offline, update or duration result is claimed.',
  source: { head: ci.head, webTree: ci.webTree, runId: ci.runId, ciReceiptSha256: hash(ciBytes), deploymentProofSha256: hash(deploymentBytes), observationSha256: hash(observedBytes) },
  deployment: { id: deployment.deploymentId, environment: deployment.environment, branch: deployment.branch, primaryUrl: primary.origin, immutableUrl: immutable.origin },
  build: prior.shell, closure: prior.closure, certificateValidationEnabled: true,
  priorFunctionalQualification: { origin: prior.origin, sourceHead: prior.suppliedDeploymentHead, assertions: 303, rawSha256: hash(priorBytes), rerunHere: false },
  harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))), http: [], immutableHttp: [], headerChecks: [],
};
await mkdir(output, { recursive: false });
let assertions = 0;
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); assertions++; };
const check = (value, label) => { assert.ok(value, label); assertions++; };
async function inventory(root) {
  const files = [];
  async function walk(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name); assert(!entry.isSymbolicLink());
      if (entry.isDirectory()) await walk(path);
      else { assert(entry.isFile()); const bytes = await readFile(path); files.push({ path: relative(root, path).split(sep).join('/'), bytes: bytes.length, sha256: hash(bytes) }); }
    }
  }
  await walk(root); return files.sort((a, b) => a.path.localeCompare(b.path));
}
const safeHeaders = ['content-type', 'content-security-policy', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'permissions-policy', 'cache-control', 'content-encoding', 'etag'];
async function fetchAsset(url, path, expected, rows) {
  const target = new URL(path, url); eq(target.origin, url.origin, 'exact explicitly observed owned origin');
  const response = await fetch(target, { redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000) });
  const bytes = Buffer.from(await response.arrayBuffer());
  const row = { path, status: response.status, bytes: bytes.length, sha256: hash(bytes), headers: Object.fromEntries(safeHeaders.filter(name => response.headers.has(name)).map(name => [name, response.headers.get(name)])) };
  rows.push(row); eq(row.status, 200, 'actual HTTPS response: ' + target.href);
  eq([row.bytes, row.sha256], [expected.bytes, expected.sha256], 'exact earlier qualified product bytes: ' + target.href);
  return row;
}
try {
  eq(prior.distribution.length, 54, 'original qualified distribution contains 54 files');
  eq(await inventory(dist), prior.distribution, 'all actual main CI files equal earlier qualified Preview before any HTTP probe');
  eq(prior.http.length, 53, 'earlier Preview includes all 53 served resources');
  const files = new Map(prior.distribution.map(value => [value.path, value]));
  const manifest = JSON.parse(await readFile(join(dist, 'shell-manifest.json')));
  eq(manifest.build, prior.shell, 'actual main CI shell is exact f1');
  for (const previous of prior.http) {
    const file = previous.path === '/' ? 'index.html' : previous.path.endsWith('/') ? previous.path.slice(1) + 'index.html' : previous.path.slice(1);
    const expected = files.get(file); check(expected, 'previous route names an actual static file');
    eq([previous.bytes, previous.sha256], [expected.bytes, expected.sha256], 'prior raw HTTP binding agrees with exact CI input');
    await fetchAsset(primary, previous.path, expected, report.http);
  }
  eq(report.http.length, 53, 'all 53 primary HTTP resources were checked'); eq(new Set(report.http.map(value => value.path)).size, 53, 'distinct canonical primary routes');
  const rootHeaders = report.http.find(value => value.path === '/').headers;
  const labHeaders = report.http.find(value => value.path === '/local-runtime/' + prior.closure + '/runtime-library/').headers;
  let global = false;
  for (const line of (await readFile(join(dist, '_headers'), 'utf8')).split('\n')) {
    if (line.startsWith('/')) global = line.trim() === '/*';
    else if (global && /^\s+\S/.test(line)) {
      const [name, ...rest] = line.trim().split(':'), key = name.toLowerCase(), expected = rest.join(':').trim();
      eq(rootHeaders[key], expected, 'root security header: ' + name); eq(labHeaders[key], expected, 'owned Lab security header: ' + name);
      report.headerChecks.push({ path: '/', name: key, expected, actual: rootHeaders[key] });
    }
  }
  for (const path of ['/sw.js', '/shell-manifest.json']) {
    const actual = report.http.find(value => value.path === path).headers['cache-control'];
    check((actual || '').split(',').map(value => value.trim()).includes('no-cache'), path + ' revalidation');
    report.headerChecks.push({ path, name: 'cache-control', expectedToken: 'no-cache', actual });
  }
  eq(report.headerChecks.length, 7, 'five security and two revalidation checks');
  eq(report.http.find(value => value.path === '/runtime/orbit-core.wasm').headers['content-type'], 'application/wasm', 'actual WASM MIME');
  // The Dashboard/source mapping is independent evidence. These immutable-URL
  // reads additionally ensure that the named deployment serves the same shell.
  for (const [path, file] of [['/', 'index.html'], ['/shell-manifest.json', 'shell-manifest.json'], ['/sw.js', 'sw.js']]) await fetchAsset(immutable, path, files.get(file), report.immutableHttp);
  eq(await inventory(dist), prior.distribution, 'actual main CI distribution unchanged after verification');
  eq(hash(await readFile(resolve(options['ci-receipt']))), hash(ciBytes), 'verified CI receipt unchanged');
  eq(hash(await readFile(resolve(options['deployment-proof']))), hash(deploymentBytes), 'observed deployment proof unchanged');
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack || error); }
finally {
  report.assertions = assertions; report.finished = new Date().toISOString();
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, head: ci.head, build: report.build, primaryAssets: report.http.length, immutableAssets: report.immutableHttp.length, headerChecks: report.headerChecks.length, assertions, functional303Rerun: false, report: join(output, 'report.json'), error: report.error }, null, 2));
  if (report.status !== 'passed') process.exitCode = 1;
}
