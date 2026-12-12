import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const results = [];
for (const name of ['wut-duration-b8-120m-49023945763', 'wut-duration-f1-60m-49030085551']) {
  const folder = '/workspace/shared/' + name, raw = folder + '/raw/evidence';
  const reportBytes = await readFile(raw + '/report.json'), report = JSON.parse(reportBytes);
  const receipt = JSON.parse(await readFile(folder + '/independent-duration-verification.json'));
  assert.equal(report.status, 'passed'); assert.equal(report.stressStatus, 'passed'); assert.equal(report.soakStatus, 'passed');
  assert.equal(report.build, receipt.build); assert.equal(report.assertions, receipt.reportedAssertions);
  assert.equal(report.targetMinutes, receipt.minutes); assert.equal(report.targetSoakMs, receipt.minutes * 60000);
  assert(report.soakElapsedMs >= report.targetSoakMs);
  assert.equal(report.checkpoints.length, receipt.minutes); assert.equal(report.switches.length, 100);
  assert.deepEqual(report.populations.map(p => p.count), [1, 2, 4, 8]);
  for (const field of ['pageErrors', 'browserConsoleErrors', 'offOriginRequests', 'failedWorkerClosures']) assert.deepEqual(report[field], []);
  const witness = report.visibilityWitness;
  assert.equal(witness.active, false); assert(witness.startedVisible && witness.finishedVisible);
  assert.equal(witness.overflow, false); assert.deepEqual(witness.events, []);
  assert(witness.finishedAtMs - witness.startedAtMs >= report.targetSoakMs);
  for (const [key, value] of Object.entries(report.metrics)) if (key !== 'whyUnavailable') assert.equal(value, null);
  const ids = report.populations.at(-1).ids, latest = new Map(), seen = new Set();
  assert.equal(new Set(ids).size, 8);
  async function save(name) {
    const bytes = await readFile(raw + '/' + name), value = JSON.parse(bytes);
    assert.equal(value.schema, 1); assert.equal(value.runtime, 'wut-orbit-v1');
    for (const key of ['x', 'y', 'vx', 'vy', 'score', 'misses', 'elapsedSeconds']) assert(Number.isFinite(value[key]));
    assert(value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1 && value.elapsedSeconds >= 0);
    seen.add(name); return { value, sha256: sha(JSON.stringify(value)) };
  }
  for (const population of report.populations) {
    assert.equal(population.actualWorkerObjects, population.count);
    for (let i = 0; i < population.count; i++) {
      const state = await save(`population-${population.count}-proof-${i + 1}.json`);
      assert.equal(state.sha256, population.savedStateSha256[i]);
    }
  }
  let elapsed = 0;
  for (const [index, checkpoint] of report.checkpoints.entries()) {
    assert.equal(checkpoint.index, index + 1); assert(checkpoint.elapsedMs > elapsed); elapsed = checkpoint.elapsedMs;
    assert(checkpoint.elapsedMs >= (index + 1) * 60000); assert.equal(checkpoint.actualLiveWorkers, 8);
    assert.equal(checkpoint.visible, true); assert([2, 4].includes(checkpoint.paneCount)); assert.deepEqual(checkpoint.ids, ids);
    for (let i = 0; i < 8; i++) {
      const state = await save(`soak-${index + 1}-${i + 1}.json`);
      assert.equal(state.sha256, checkpoint.stateSha256[i]); assert.equal(state.value.elapsedSeconds, checkpoint.simulationElapsedSeconds[i]);
      assert(state.value.elapsedSeconds > (latest.get(ids[i]) ?? 0)); latest.set(ids[i], state.value.elapsedSeconds);
    }
  }
  const extraSaves = (await readdir(raw)).filter(name => /^(?:before|after)-.*\.json$/.test(name) || /^population-[1-8]-new-save\.json$/.test(name));
  assert.equal(extraSaves.filter(name => /^population-/.test(name)).length, 8);
  for (const name of extraSaves) await save(name);
  assert.equal(seen.size, receipt.allSaveFilesVerified);
  const events = (await readFile(raw + '/events.ndjson', 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  const checkpoints = events.filter(e => e.phase === 'soak-checkpoint'); assert.equal(checkpoints.length, report.targetMinutes);
  assert.equal(events.filter(e => e.phase === 'soak-started').length, 1);
  for (const [i, event] of checkpoints.entries()) {
    assert.equal(event.checkpoint, i + 1); assert.equal(event.elapsedMs, report.checkpoints[i].elapsedMs);
    assert.equal(event.liveWorkers, 8); assert.equal(event.pageErrors, 0);
  }
  results.push({ folder: name, status: 'passed', reportSha256: sha(reportBytes), minutes: report.targetMinutes, actualElapsedMs: report.soakElapsedMs,
    checkpoints: report.checkpoints.length, allSaveFilesVerified: seen.size, timedSavesVerified: report.checkpoints.length * 8,
    lastSimulationElapsedSeconds: [...latest.values()], nativeVisibleIntervalMs: witness.finishedAtMs - witness.startedAtMs,
    limits: 'Actual foreground owned Orbit workload only; no positive hidden transition, OS/background/crash, external game, RAM or physical-device qualification.' });
}
await writeFile('/workspace/shared/wut-duration-root-review-60-120-20261213/native-saves-review.json', JSON.stringify({ schema: 1, results }, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(results.map(({ folder, status, allSaveFilesVerified, minutes, actualElapsedMs }) => ({ folder, status, allSaveFilesVerified, minutes, actualElapsedMs })), null, 2));
