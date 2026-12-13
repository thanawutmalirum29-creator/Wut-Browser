import assert from 'node:assert/strict'
import test from 'node:test'
import { errors } from 'playwright-core'
import { launchChromium } from '../host.mjs'

const options = Object.freeze({ executablePath: '/test/chromium', chromiumSandbox: true, timeout: 12_000 })

test('a cold Chromium timeout retries once with the same sandbox and launch options', async () => {
  const calls = []
  const browser = {}
  const launch = async input => {
    calls.push(input)
    if (calls.length === 1) throw new errors.TimeoutError('cold launch')
    return browser
  }
  const result = await launchChromium(options, new AbortController().signal, { launch })
  assert.equal(result, browser)
  assert.deepEqual(calls, [options, options])
})

test('permanent errors fail immediately and a second launch timeout is final', async () => {
  for (const [error, expected] of [[new Error('sandbox unavailable'), 1], [new errors.TimeoutError('timeout'), 2]]) {
    let calls = 0
    const launch = async () => {
      calls++
      throw error
    }
    await assert.rejects(launchChromium(options, new AbortController().signal, { launch }), e => e === error)
    assert.equal(calls, expected)
  }
})

test('a cancelled session cannot start another process during retry backoff', async () => {
  const controller = new AbortController()
  let calls = 0
  const launch = async () => {
    calls++
    setImmediate(() => controller.abort())
    throw new errors.TimeoutError('cold launch')
  }
  await assert.rejects(launchChromium(options, controller.signal, { launch }), { name: 'AbortError' })
  await assert.rejects(launchChromium(options, controller.signal, { launch }), { name: 'AbortError' })
  assert.equal(calls, 1)
})
