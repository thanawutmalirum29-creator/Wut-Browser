import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const fixture = fileURLToPath(new URL('./startup-retention-fixture.mjs', import.meta.url))

async function verifyScenario(scenario) {
  // Isolate the browser stub from the real sandboxed Chromium suites. Storage,
  // consent, the session pool and the peer listener all run their real code.
  const { stdout } = await run(process.execPath,
    ['--experimental-test-module-mocks', fixture, scenario], { timeout: 15000 })
  const result = JSON.parse(stdout)
  assert.equal(result.scenario, scenario)
  assert.equal(result.failure, 'EADDRINUSE')
  assert.equal(result.closed, result.launched)
  assert.equal(result.finalGuestCount, 0)
}

// Literal names keep each scenario visible to the existing release inventory validator.
test('transient peer startup failure preserves authorized encrypted sessions and profiles through retry',
  { timeout: 20000 }, () => verifyScenario('retained'))
test('peer startup failure forgets guests when owner consent is withdrawn',
  { timeout: 20000 }, () => verifyScenario('revoked'))
test('peer startup failure forgets old guests without overwriting a newer consent revision',
  { timeout: 20000 }, () => verifyScenario('superseded'))

test('a same-consent WUT2 peer listener restart preserves its encrypted authority over native TCP',
  { timeout: 20000 }, async () => {
    const tcp = fileURLToPath(new URL('./peer-authority-tcp-fixture.mjs', import.meta.url))
    const { stdout } = await run(process.execPath, [tcp], { timeout: 15000 })
    const result = JSON.parse(stdout)
    assert.equal(result.sameAuthority, true)
    assert.equal(result.sameSession, true)
    assert.equal(result.ownerStopRevokes, true)
  })

test('a real WUT2 runtime restart retains its grant, profile and replay boundary until owner stop',
  { timeout: 150000 }, async () => {
    // Keep every fixed-port peer-listener fixture in this sequential file.
    const native = fileURLToPath(new URL('./peer-runtime-recovery-fixture.mjs', import.meta.url))
    const { stdout } = await run(process.execPath, [native], { timeout: 140000 })
    const result = JSON.parse(stdout)
    assert.equal(result.sameAuthority, true)
    assert.equal(result.sameProfile, true)
    assert.equal(result.retainedSessions, 1)
    assert.equal(result.replayRejected, true)
    assert.equal(result.revokedAfterStop, true)
  })
