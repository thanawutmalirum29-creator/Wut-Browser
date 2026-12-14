import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate as turn } from 'node:timers/promises'
import { captureLifetime } from '../capture-lifetime.mjs'

const deferred = () => Promise.withResolvers()
function session(send = async () => ({ data: 'owned' })) {
  const value = new EventEmitter()
  value.sends = []
  value.detaches = 0
  value.send = (...args) => { value.sends.push(args[0]); return send(...args) }
  value.detach = async () => { value.detaches++; value.emit('close') }
  return value
}

test('navigation during attachment releases that session before allocating a replacement', async () => {
  const first = deferred(), next = session(), old = session()
  let attached = 0
  const captures = captureLifetime(() => ++attached === 1 ? first.promise : next)
  const stale = captures.run(cdp => cdp.send('Page.captureScreenshot'))
  const rejected = assert.rejects(stale, /^Error: recovering$/)
  await turn()
  captures.invalidate()
  await rejected
  let completed = false
  const fresh = captures.run(cdp => cdp.send('Page.captureScreenshot')).then(value => { completed = true; return value })
  await turn()
  assert.equal(attached, 1)
  assert.equal(completed, false)
  first.resolve(old)
  assert.deepEqual(await fresh, { data: 'owned' })
  assert.deepEqual(old.sends, [])
  assert.equal(old.detaches, 1)
  assert.equal(attached, 2)
  assert.equal(old.listenerCount('close'), 0)
  captures.close()
  await turn()
})

test('navigation during measurement cannot issue a stale screenshot after that measurement finishes', async () => {
  const metrics = deferred(), old = session(() => metrics.promise)
  const captures = captureLifetime(() => old)
  const stale = captures.run(async cdp => {
    await cdp.send('Page.getLayoutMetrics')
    return cdp.send('Page.captureScreenshot')
  })
  const rejected = assert.rejects(stale, /^Error: recovering$/)
  await turn()
  captures.invalidate()
  await rejected
  metrics.resolve({})
  await turn()
  assert.deepEqual(old.sends, ['Page.getLayoutMetrics'])
  assert.equal(old.detaches, 1)
  captures.close()
})

test('a late old screenshot cannot clear or detach the replacement capture', async () => {
  const oldReply = deferred(), newReply = deferred()
  const old = session(() => oldReply.promise), next = session(() => newReply.promise)
  let attached = 0
  const captures = captureLifetime(() => ++attached === 1 ? old : next)
  const stale = captures.run(cdp => cdp.send('Page.captureScreenshot'))
  const rejected = assert.rejects(stale, /^Error: recovering$/)
  await turn()
  captures.invalidate()
  await rejected
  const fresh = captures.run(cdp => cdp.send('Page.captureScreenshot'))
  await turn()
  oldReply.resolve({ data: 'obsolete' })
  await turn()
  assert.equal(next.detaches, 0)
  assert.deepEqual(next.sends, ['Page.captureScreenshot'])
  newReply.resolve({ data: 'current' })
  assert.deepEqual(await fresh, { data: 'current' })
  assert.equal(attached, 2)
  captures.close()
  await turn()
  assert.equal(old.detaches, 1)
  assert.equal(next.detaches, 1)
})

async function assertRetiredLease(failure) {
  const reply = deferred(), cleanup = deferred(), old = session(() => reply.promise), next = session()
  old.detach = () => { old.detaches++; return failure === 'pending' ? cleanup.promise : Promise.reject(Error('detach failed')) }
  let attached = 0
  const captures = captureLifetime(() => ++attached === 1 ? old : next)
  const stale = captures.run(cdp => cdp.send('Page.captureScreenshot'))
  const rejected = assert.rejects(stale, /^Error: recovering$/)
  await turn()
  captures.invalidate()
  await rejected
  let finished = false
  const fresh = captures.run(cdp => cdp.send('Page.captureScreenshot')).then(value => { finished = true; return value })
  await turn()
  captures.invalidate()
  assert.equal(attached, 1)
  assert.equal(old.detaches, 1)
  assert.equal(finished, false)
  old.emit('close')
  assert.deepEqual(await fresh, { data: 'owned' })
  assert.equal(attached, 2)
  reply.resolve({ data: 'obsolete' })
  cleanup.resolve()
  captures.close()
  await turn()
}

test('a pending detach retains one lease until actual close', async () => {
  await assertRetiredLease('pending')
})

test('a rejected detach retains one lease until actual close', async () => {
  await assertRetiredLease('rejected')
})

test('closing during attachment never allocates another capture or waits for cleanup to reject new work', async () => {
  const opening = deferred(), old = session()
  let attached = 0
  const captures = captureLifetime(() => { attached++; return opening.promise })
  const stale = captures.run(cdp => cdp.send('Page.captureScreenshot'))
  const rejected = assert.rejects(stale, /^Error: gone$/)
  await turn()
  captures.close()
  await rejected
  await assert.rejects(captures.run(() => assert.fail('closed capture executed')), /^Error: gone$/)
  opening.resolve(old)
  await turn()
  assert.equal(attached, 1)
  assert.equal(old.detaches, 1)
  assert.deepEqual(old.sends, [])
})

test('an unsuccessful attachment can be retried without retaining a poisoned capture', async () => {
  const next = session()
  let attached = 0
  const captures = captureLifetime(() => ++attached === 1 ? Promise.reject(Error('attach failed')) : next)
  await assert.rejects(captures.run(cdp => cdp.send('Page.captureScreenshot')), /attach failed/)
  assert.deepEqual(await captures.run(cdp => cdp.send('Page.captureScreenshot')), { data: 'owned' })
  assert.equal(attached, 2)
  captures.close()
  await turn()
})

test('closing also releases a frame already waiting behind retired cleanup', async () => {
  const reply = deferred(), cleanup = deferred(), old = session(() => reply.promise)
  old.detach = () => { old.detaches++; return cleanup.promise }
  let attached = 0
  const captures = captureLifetime(() => { attached++; return old })
  const stale = captures.run(cdp => cdp.send('Page.captureScreenshot'))
  const interrupted = assert.rejects(stale, /^Error: recovering$/)
  await turn()
  captures.invalidate()
  await interrupted
  const waiting = captures.run(() => assert.fail('closed waiting frame executed'))
  const gone = assert.rejects(waiting, /^Error: gone$/)
  await turn()
  captures.close()
  await gone
  assert.equal(attached, 1)
  assert.equal(old.detaches, 1)
  old.emit('close')
  cleanup.resolve()
  reply.resolve({ data: 'obsolete' })
  await turn()
})
