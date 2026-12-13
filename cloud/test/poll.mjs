import { setTimeout as delay } from 'node:timers/promises'

// Playwright waitForFunction tests the truthiness of the immediate return
// value. For getStats() a Promise is truthy even when it resolves to false.
export async function poll(read, matches, label, timeout = 30_000) {
  const deadline = performance.now() + timeout
  do {
    const value = await read()
    if (matches(value)) return value
    await delay(100)
  } while (performance.now() < deadline)
  throw new Error('Timed out waiting for ' + label)
}
