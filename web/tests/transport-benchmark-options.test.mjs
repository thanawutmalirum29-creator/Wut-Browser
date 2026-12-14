import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const driver = fileURLToPath(new URL('transport-benchmark.mjs', import.meta.url))
async function scratch(t) {
  const path = await mkdtemp(join(tmpdir(), 'wut-transport-'))
  t.after(() => rm(path, { recursive:true, force:true }))
  return path
}
function rejects(output, args, message) {
  const child = spawnSync(process.execPath, [driver, ...args, '--output', output], {
    encoding:'utf8', env:{ ...process.env, WUT_CHROMIUM:join(output, 'no-browser') }
  })
  assert.equal(child.status, 1, child.stderr)
  assert.match(child.stderr, message)
}

test('rejects unsupported capture targets before creating a report or opening a browser', async t => {
  const dir = await scratch(t)
  for (const [flag, value, reason] of [
    ['--rates', '10001', /Rates must be unique/],
    ['--height', '1080', /fixed Snapshot height/],
    ['--interval', '0.09', /Snapshot interval/],
    ['--interval', 'NaN', /Snapshot interval/],
    ['--scene-ms', '100.5', /Scene period/]
  ]) rejects(join(dir, 'new'), [flag, value], reason)
  assert.deepEqual(await readdir(dir), [])
})

test('keeps raw failures even if the aggregate report went missing', async t => {
  const dir = await scratch(t)
  const file = '8kbps-2screens.json'
  const original = '{"status":"setup-failed"}\n'
  await writeFile(join(dir, file), original)
  rejects(dir, ['--rates','8','--screens','2','--height','720','--interval','.1','--scene-ms','100'], /EEXIST/)
  assert.deepEqual(await readdir(dir), [file])
  assert.equal(await readFile(join(dir, file), 'utf8'), original)
})
