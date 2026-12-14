import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { captureLifetime } from '/workspace/scratch/7b31a3e72acd/Wut-Browser-desktop-capture-lifetime/desktop/host/capture-lifetime.mjs'

const helper = '/workspace/scratch/7b31a3e72acd/Wut-Browser-desktop-capture-lifetime/desktop/host/capture-lifetime.mjs'
const hash = async () => createHash('sha256').update(await readFile(helper)).digest('hex')
const before = await hash(), cases = []
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
async function promptly(promise) {
  let timer
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('closed waiter remained tied to deferred cleanup')), 1000) })]) }
  finally { clearTimeout(timer) }
}
for (const phase of ['attachment', 'detach']) {
  test('close rejects an already waiting replacement during deferred ' + phase, async () => {
    const attachment = deferred(), detachment = deferred(), read = deferred()
    const session = new EventEmitter()
    let attaches = 0, sends = 0
    session.send = () => { sends++; return read.promise }
    session.detach = async () => { await detachment.promise; session.emit('close') }
    const lifetime = captureLifetime(() => { attaches++; return attachment.promise })
    if (phase === 'detach') attachment.resolve(session)
    const first = lifetime.run(surface => surface.send('Page.getLayoutMetrics')).then(() => 'unexpected-value', error => error.message)
    await tick()
    lifetime.invalidate()
    assert.equal(await first, 'recovering')
    const waiting = lifetime.run(() => 'must-not-run').then(value => value, error => error.message)
    await tick()
    assert.equal(attaches, 1, 'retired resource gates replacement allocation')
    const at = performance.now()
    try {
      lifetime.close()
      assert.equal(await promptly(waiting), 'gone', 'close cancels a caller already waiting for cleanup')
      assert.equal(await promptly(lifetime.run(() => 'must-not-run').then(value => value, error => error.message)), 'gone', 'new closed work rejects without joining cleanup')
      assert.equal(attaches, 1)
      cases.push({ phase, status: 'passed', elapsedMs: Math.round(performance.now() - at), attaches, sends })
    } finally {
      attachment.resolve(session); detachment.resolve(); read.reject(Error('fixture cleanup'))
      await tick()
    }
  })
}
after(async () => {
  const after = await hash()
  assert.equal(after, before)
  await writeFile('/workspace/scratch/7b31a3e72acd/evidence/desktop-capture-independent/close-waiter.json', JSON.stringify({
    schema: 1, status: cases.length === 2 ? 'passed' : 'failed', source: helper, before, after,
    scope: 'Independent deterministic lifecycle controls with deferred CDP resources; no browser or timeout policy substitution.', cases
  }, null, 2) + '\n')
})
