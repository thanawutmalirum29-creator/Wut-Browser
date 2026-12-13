import test from 'node:test'
import assert from 'node:assert/strict'
import { loadGame } from '../host.mjs'
import { catalog } from '../updates.mjs'

// A closed fixture for policy decisions only. Never contact a game or a CDN.
const entry = { id: 'sample', title: 'Sample', url: 'https://game.example.org/play',
  assets: ['https://assets.example.org'], sockets: ['https://events.example.org'] }
test('game navigation, asset and secure socket permissions are independent', async () => {
  for (const origin of ['*', 'https://*.example.org', 'http://assets.example.org', 'https://[::1]',
    'https://metadata.google.internal', 'https://user@assets.example.org', 'https://assets.example.org/path']) {
    for (const list of ['assets', 'sockets']) assert.throws(() => catalog([{ ...entry, [list]: [origin] }]))
  }
  const game = catalog([entry]).get('sample')
  let handle, socket
  const page = {
    route: (_, callback) => { handle = callback },
    routeWebSocket: (_, callback) => { socket = callback },
    goto: async () => ({ ok: () => true })
  }
  await loadGame(page, game, false, 10)
  const check = async (url, nav = false, status = 200) => {
    let result
    await handle({
      request: () => ({ url: () => url, isNavigationRequest: () => nav }),
      fetch: async opts => { assert.equal(opts.maxRedirects, 0); return { status: () => status } },
      fulfill: () => { result = 'accepted' },
      abort: () => { result = 'blocked' }
    })
    return result
  }
  assert.equal(await check(game.url, true), 'accepted')
  assert.equal(await check('https://assets.example.org/app.js'), 'accepted')
  assert.equal(await check('https://assets.example.org/play', true), 'blocked')
  assert.equal(await check('https://assets.example.org/image.webp', false, 302), 'blocked')
  assert.equal(await check('https://events.example.org/app.js'), 'blocked')
  assert.equal(await check('https://assets.example.org.bad.example/app.js'), 'blocked')
  for (const url of ['wss://events.example.org/chat', 'ws://events.example.org/chat', 'wss://assets.example.org/']) {
    let allowed
    await socket({ url: () => url, connectToServer: () => { allowed = true }, close: () => { allowed = false } })
    assert.equal(allowed, url === 'wss://events.example.org/chat')
  }
})

test('a denied game stays denied, distinct from Wut authentication', async () => {
  let attempts = 0
  const page = { route() {}, routeWebSocket() {}, goto() {
    attempts++
    return { ok: () => false, status: () => 403 }
  } }
  await assert.rejects(loadGame(page, entry, false, 10), /game-denied/)
  assert.equal(attempts, 1)
})
