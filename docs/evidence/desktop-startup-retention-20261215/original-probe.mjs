import { mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, access, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const repo = process.argv[2]
const source = rel => pathToFileURL(join(repo, rel)).href
let launches = 0, closes = 0
mock.module(source('desktop/host/browser.mjs'), { namedExports: {
  checkBrowser: async () => {},
  launchTab: async () => { launches++; return { close: async () => { closes++ }, probe: async () => {}, execute: async () => ({}) } },
  heights: [144,240,360,480,720,1080], rates: [1,5,10,15,20,24,30,60]
} })
const { hostState } = await import(source('desktop/host/state.mjs'))
const { startHost } = await import(source('desktop/host/index.mjs'))
const directory = await mkdtemp(join(tmpdir(), 'wut-startup-data-probe-'))
const server = createServer(socket => socket.destroy())
const originalBrowser = process.env.WUT_CHROMIUM
process.env.WUT_CHROMIUM = process.execPath
const exists = file => access(file).then(() => true, () => false)
try {
  const state = await hostState(directory)
  const profileId = randomUUID()
  const profile = join(directory, 'profiles', profileId)
  await mkdir(profile, { recursive: true })
  const marker = join(profile, 'owned-retention-marker')
  await writeFile(marker, 'keep-this-owned-profile')
  const record = { profileId, session: randomBytes(32).toString('hex'), tabId: randomUUID(),
    url: 'https://owned.example.test/', height: 360, fps: 1, seq: 0, seen: Date.now() }
  await state.save([record])
  const before = await state.load()
  const networkFile = join(directory, 'network.json')
  await writeFile(networkFile, '{}')
  const owner = { revision: randomUUID(), store: { read() {}, write() {} } }
  server.listen(49637, '127.0.0.1')
  await once(server, 'listening')
  let failure
  try {
    await startHost({ directory, networkFile, owner, signal: new AbortController().signal, report() {} })
  } catch (error) { failure = { name: error.name, code: error.code, message: error.message } }
  const result = {
    source: '48af8cdf02594d14f102d06cc6fbf337635c1f7f',
    scope: 'Real encrypted state, filesystem and TCP bind; only Chromium preflight/tab execution mocked',
    files: Object.fromEntries(await Promise.all(['desktop/host/index.mjs','desktop/host/sessions.mjs','desktop/host/state.mjs','desktop/host/peer.mjs'].map(async p => [p, createHash('sha256').update(await readFile(join(repo,p))).digest('hex')]))),
    before: { sessions: before.length, marker: true },
    failure, launches, closes,
    after: { sessions: (await state.load()).length, marker: await exists(marker), profile: await exists(profile) }
  }
  console.log(JSON.stringify(result, null, 2))
  assert.equal(failure?.code, 'EADDRINUSE')
  assert.equal(result.after.sessions, 1, 'Transient bind failure must preserve still-authorized session metadata')
  assert.equal(result.after.marker, true, 'Transient bind failure must preserve the owned profile')
} finally {
  if (server.listening) await new Promise(resolve => server.close(resolve))
  if (originalBrowser === undefined) delete process.env.WUT_CHROMIUM
  else process.env.WUT_CHROMIUM = originalBrowser
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  mock.restoreAll()
}
