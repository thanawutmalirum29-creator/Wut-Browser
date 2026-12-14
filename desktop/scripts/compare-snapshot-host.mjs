// Side-by-side host execution on an identical local screen, without Internet
// or an installed Desktop app. The baseline is pinned to the v0.1.8 tag SHA.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchTab } from '../host/browser.mjs'
import '../../app/src/main/assets/cloud/smart-network.js'

const baseline = '9777ca3d17667d080ecb4e14a2d851fc8c332614'
const root = fileURLToPath(new URL('../../', import.meta.url))
const sha = async path => createHash('sha256').update(await readFile(path)).digest('hex')
const work = await mkdtemp(join(tmpdir(), 'wut-compare-'))
const report = {
  baseline, started: new Date().toISOString(), node: process.version,
  benchmarkSha256: await sha(new URL(import.meta.url)),
  hostSha256: await sha(join(root, 'desktop/host/browser.mjs')),
  policySha256: await sha(join(root, 'app/src/main/assets/cloud/smart-network.js')),
  observations: []
}

async function previousHost() {
  // Run the original module and its original local dependencies in a
  // disposable directory. Both versions share one installed Playwright.
  for (const path of ['desktop/host/browser.mjs', 'desktop/host/egress.mjs', 'desktop/host/sender.mjs', 'cloud/control.mjs']) {
    const content = execFileSync('git', ['show', baseline + ':' + path], { cwd: root })
    await mkdir(join(work, path, '..'), { recursive: true })
    await writeFile(join(work, path), content)
  }
  await symlink(join(root, 'desktop/node_modules'), join(work, 'node_modules'), 'dir')
  return import(pathToFileURL(join(work, 'desktop/host/browser.mjs')))
}

const url = 'https://scoreboard.owned.invalid/'
const body = `<!doctype html><style>
body { font: 16px/35px sans-serif; background:#19314a; color:#e6f3ff; margin:16px }
b { float:right; background:#186649; padding:0 20px }
</style><b>Turn 0</b>Trail log · 8 players
${Array.from({ length: 8 }, (_, i) => '<div>Player ' + (i + 1) + ' collected ' + (i + 2) + ' stones at the gate</div>').join('')}`

async function compare(launch, cases) {
  let page
  const tab = await launch({
    state: { session: 'owned-fixture', url, height: 360, fps: 1, seq: 0 },
    profile: await mkdtemp(join(work, 'profile-')),
    executablePath: process.env.WUT_CHROMIUM || '/usr/bin/chromium',
    onFault: () => { throw Error('Host interrupted') }, save: async () => {},
    async onPage(opened) {
      page = opened
      await page.route('**/*', route => route.request().url() === url
        ? route.fulfill({ contentType: 'text/html', body }) : route.abort())
    }
  })
  try {
    await page.waitForSelector('b')
    const version = page.context().browser().version()
    if (report.browser) assert.equal(report.browser, version)
    report.browser = version
    for (const [mode, capture] of cases) {
      let known
      const row = { mode, capture, binaryBytes: 0, base64Bytes: 0, hostReplyBytes: 0, changed: 0, unchanged: 0 }
      for (let turn = 1; turn <= 5; turn++) {
        // Keep the old host's one-second image cache from masking a change.
        await wait(1050)
        await page.locator('b').evaluate((node, n) => { node.textContent = 'Turn ' + n }, turn)
        const frame = await tab.execute({ op: 'frame', capture, known })
        assert.ok(frame.data && frame.hash && frame.hash !== known)
        known = frame.hash
        row.changed++
        row.binaryBytes += Buffer.byteLength(frame.data, 'base64')
        row.base64Bytes += frame.data.length
        const size = await page.evaluate(async data => {
          const image = new Image()
          image.src = 'data:image/jpeg;base64,' + data
          await image.decode()
          return [image.naturalWidth, image.naturalHeight]
        }, frame.data)
        assert.equal(size[1], capture?.height ?? 360)
        assert.ok(Math.abs(size[0] - 16 * size[1] / 9) < 1)
        if (row.decoded) assert.deepEqual(size, row.decoded)
        row.decoded = size
        const duplicate = await tab.execute({ op: 'frame', capture, known })
        assert.equal(duplicate.data, null)
        assert.equal(duplicate.hash, known)
        row.unchanged++
        row.hostReplyBytes += Buffer.byteLength(JSON.stringify(frame)) + Buffer.byteLength(JSON.stringify(duplicate))
      }
      console.error(JSON.stringify(row))
      report.observations.push(row)
    }
  } finally { await tab.close() }
}

try {
  const older = await previousHost()
  const policy = new globalThis.WutNetwork()
  const setting = mode => {
    const { height, jpeg } = policy.plan(0, { mode, height: 360 })
    return { height, jpeg }
  }
  const balanced = setting('balanced'), saver = setting('saver')
  // Select the fixed tier for a deterministic comparison, without claiming
  // any measured link speed or a live transition.
  policy.level = 1
  const low = setting('auto')
  await compare(older.launchTab, [['0.1.8', undefined]])
  await compare(launchTab, [['balanced', balanced], ['auto-level-1', low], ['saver', saver]])
  assert.equal(report.observations[0].binaryBytes, report.observations[1].binaryBytes)
  report.finished = new Date().toISOString()
  console.log(JSON.stringify(report, null, 2))
} finally { await rm(work, { recursive: true, force: true, maxRetries: 3 }) }
