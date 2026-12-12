import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localRuntimeSnapshot } from '../scripts/local-runtime-files.mjs';
import { selectEngines, hash, inventory, frozenBuild } from './local-runtime-support.mjs';
import { downloadOrigin } from './local-runtime-download-fixture.mjs';
import { qualifyDownloadRetry } from './local-runtime-download-retry.mjs';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..'), root = dirname(web);
const output = process.env.WUT_LOCAL_DOWNLOAD_RETRY_EVIDENCE, freezePath = process.env.WUT_LOCAL_DOWNLOAD_RETRY_FREEZE;
assert(output && freezePath && isAbsolute(output) && isAbsolute(freezePath) && !resolve(output).startsWith(web + sep));
await mkdir(output, { recursive: false }); assert.equal((await readdir(output)).length, 0);
const frozenBytes = await readFile(freezePath), freeze = JSON.parse(frozenBytes);
const candidate = await frozenBuild(resolve(process.env.WUT_LOCAL_DOWNLOAD_DIST || join(web, 'dist')), join(output, 'candidate'));
assert.equal(candidate.manifest.build, '15b86338429cde467b7b5721');
const byPath = files => [...files].sort((a, b) => a.path.localeCompare(b.path));
assert.deepEqual(byPath(candidate.files), byPath(freeze.dist), 'all 61 approved product bytes, not a build label alone'); assert.equal(candidate.files.length, 61);
const closure = localRuntimeSnapshot(); assert.equal(closure.build, '97a4bf8b50e7504007a1c431'); assert.equal(closure.files.length, 23);
for (const item of freeze.sourceFiles) assert.equal(hash(await readFile(join(root, item.path))), item.sha256, 'exact source before targeted retry: ' + item.path);
let assertions = 0; const eq = (a, b, label) => { assert.deepEqual(a, b, label); assertions++; }, check = (value, label) => { assert.ok(value, label); assertions++; };
const report = { schema: 1, status: 'running', started: new Date().toISOString(), scope: 'Targeted initial Download HTTP503 and explicit Retry only. Does not rerun or claim a complete transport/Reopen/offline/update suite. The prior full report remains FAILED384; all-full-suite CI is still required.', sourceFreezeSha256: hash(frozenBytes), sources: freeze.sourceFiles, candidate, closure: { build: closure.build, files: closure.files.map(file => ({ path: file.path, bytes: file.bytes.length, sha256: file.sha256 })) }, engines: [] };
const host = await downloadOrigin(candidate), selected = selectEngines(process.env.WUT_LOCAL_DOWNLOAD_ENGINES);
try {
  for (const name of selected) {
    const before = assertions;
    const row = await qualifyDownloadRetry({ name, host, candidate, closure, eq, check }); row.assertions = assertions - before; report.engines.push(row);
    await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  eq(byPath(await inventory(candidate.snapshot)), byPath(candidate.files), 'targeted fixture never changes approved product bytes');
  for (const item of freeze.sourceFiles) eq(hash(await readFile(join(root, item.path))), item.sha256, 'source frozen after targeted retry: ' + item.path);
  report.status = report.engines.length === selected.length && report.engines.every(row => row.status === 'passed') ? 'passed' : 'failed';
} finally { await host.stop(); report.assertions = assertions; report.finished = new Date().toISOString(); await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ status: report.status, scope: 'targeted-only', assertions, engines: report.engines.map(({ engine, status, assertions, error }) => ({ engine, status, assertions, error })), report: join(output, 'report.json') }, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
