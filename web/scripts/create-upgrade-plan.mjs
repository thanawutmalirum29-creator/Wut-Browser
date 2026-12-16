import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// Build the actual locked historic sources; never invent an update identifier.
const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repository = resolve(web, '..');
const output = process.env.WUT_PLATFORM_UPGRADE_PLAN;
assert.ok(output && output.startsWith(repository + '/evidence/'), 'write the CI plan only in repository evidence');
const baselines = [
  { version: '0.1.1', directory: 'baselines/pwa011', source: '62ed04f624de06cc4af83413083e77982e74e014', build: '78ff61a73b7fcaa82f10937a' },
  { version: '0.1.2', directory: 'baselines/files012', source: '2c81d9d2bfdbd208bbb6a8c12b566fb679579142', build: 'a4588e98c0bd051d8882352a' },
];
const distributions = [];
for (const baseline of baselines) {
  const checkout = resolve(repository, baseline.directory);
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: checkout, encoding: 'utf8' }).trim(), baseline.source, 'exact historic source');
  assert.equal(JSON.parse(await readFile(resolve(checkout, 'web/package.json'))).version, baseline.version, 'actual historic package version');
  const dist = resolve(checkout, 'web/dist');
  const manifest = JSON.parse(await readFile(resolve(dist, 'shell-manifest.json')));
  assert.equal(manifest.build, baseline.build, 'reproduce the reviewed historic shell bytes');
  distributions.push({ version: baseline.version, dist, build: manifest.build, source: baseline.source });
}
assert.equal(JSON.parse(await readFile(resolve(web, 'package.json'))).version, '0.4.0');
const current = JSON.parse(await readFile(resolve(web, 'dist/shell-manifest.json')));
distributions.push({ version: '0.4.0', dist: resolve(web, 'dist'), build: current.build,
  source: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim() });
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ schema: 1, distributions }, null, 2) + '\n');
console.log(JSON.stringify({ output, distributions }, null, 2));
