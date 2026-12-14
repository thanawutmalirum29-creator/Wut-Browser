import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { gateway } from '../gateway.mjs'
import { fingerprint } from '../devices.mjs'

const token = () => randomBytes(32).toString('base64url')

async function controls(t) {
  const key = token(), player = fingerprint(token())
  const agent = { id: 'fixture', keyHash: fingerprint(key), players: [player], apps: ['editor'] }
  const host = gateway(() => ({ agents: [agent] }))
  const send = data => host.report(key, { version: 1, id: agent.id, ...data })
  send({ hello: { capture: true, input: true,
    apps: [{ id: 'editor', title: 'Owned editor', runtime: 'application' }] } })
  const lifetime = new AbortController()
  let input
  const pending = host.launch({ game: host.directory(player).games[0], snapshot: { height: 360 },
    signal: lifetime.signal, connected() {}, end: () => lifetime.abort(), onFrame() {},
    onControl: value => { input = value } })
  const open = await send({ lane: 'session' })
  send({ result: { id: open.id, ok: true } })
  await pending
  t.after(async () => {
    lifetime.abort()
    const close = await send({ lane: 'session' })
    assert.equal(close.op, 'close')
    send({ result: { id: close.id, ok: true } })
  })
  return async (command, value) => {
    const pending = input(command)
    const request = await send({ lane: 'input' })
    assert.equal(request.session, open.session)
    send({ result: { id: request.id, ok: true, value } })
    return pending
  }
}

test('gateway never forwards failed, masked or password copy responses', async t => {
  const apply = await controls(t)
  for (const value of [
    { ok: false, text: 'owned fixture' },
    { ok: true, text: 'owned fixture', focus: 'password' },
    { ok: true, text: 'owned fixture', focus: 'pin' },
    { ok: true, text: 'owned fixture', focus: 'text', caret: { masked: true } },
    { ok: true, text: 'owned fixture', caret: { masked: true } }
  ]) {
    const response = await apply({ op: 'copy' }, value)
    assert.equal(Object.hasOwn(response, 'text'), false)
    assert.equal(response.ok, value.ok)
  }
  assert.deepEqual(await apply({ op: 'all' }, { ok: true, text: 'not a copy' }), { ok: true })
  assert.deepEqual(await apply({ op: 'copy' }, null), { ok: false })
})

test('gateway keeps ordinary copy compatibility and only forwards bounded caret metadata', async t => {
  const apply = await controls(t)
  const caret = { length: 10, start: 2, end: 5 }
  assert.deepEqual(await apply({ op: 'copy' }, { ok: true, text: 'old provider' }),
    { ok: true, text: 'old provider' })
  const { text, ...metadata } = await apply({ op: 'copy' }, {
    ok: true, text: 'x'.repeat(40000), focus: 'text', caret: { ...caret, text: 'not metadata' }, ignored: 'discard'
  })
  assert.equal(text.length, 32768)
  assert.equal(/^x+$/.test(text), true)
  assert.deepEqual(metadata, { ok: true, focus: 'text', caret })
  assert.deepEqual(await apply({ op: 'insert', text: 'owned fixture' }, {
    ok: true, focus: 'password', caret, text: 'never copy'
  }), { ok: true, focus: 'password', caret: { masked: true } })
  for (const invalid of [
    { length: 4097, start: 0, end: 1 }, { length: 4, start: -1, end: 1 },
    { length: 4, start: 3, end: 1 }, { length: 4, start: 0, end: 5 },
    { length: 4.5, start: 0, end: 1 }, { length: '4', start: 0, end: 1 }
  ]) {
    assert.deepEqual(await apply({ op: 'all' }, { ok: true, focus: 'text', caret: invalid }),
      { ok: true, focus: 'text' })
  }
  assert.deepEqual(await apply({ op: 'all' }, { ok: false, focus: 'text', caret }),
    { ok: false, focus: 'text' })
})
