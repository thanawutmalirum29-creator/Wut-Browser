// One real receiver, N Orbit publishers. Use --minutes for the release's timed run.
// Without --minutes this is a short functional and decoding probe.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { config, createHost } from '../server.mjs'
import { launchGame } from '../host.mjs'

const { values } = parseArgs({ options: { streams: { type: 'string' }, minutes: { type: 'string' } } })
const streams = Number(values.streams)
const minutes = Number(values.minutes ?? '0')
assert.ok([1, 2, 4, 6, 8].includes(streams), 'Use --streams 1, 2, 4, 6 or 8')
const channel = process.env.WUT_CHANNEL ?? 'preview'
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)))
const durations = { smoke: [0], preview: [0, 30, 60], stable: version === '0.5.3' ? [0, 10] : [0, 30, 60, 120] }
assert.ok(Object.hasOwn(durations, channel) && durations[channel].includes(minutes), 'Invalid duration for this channel')
assert.ok(!minutes || streams === 8, 'Timed qualification requires eight simultaneous games')
const root = new URL('../../', import.meta.url)
const report = {
  started: new Date().toISOString(), channel, streams, minutes, status: 'failed', checkpoints: [],
  source: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  scope: 'Chromium, owned Orbit game, independent HTTPS loopback servers on one machine'
}

async function hashes() {
  const files = ['cloud/test/multiscreen.mjs', 'cloud/package-lock.json',
    'web/public/runtime/orbit-worker.js', 'web/public/runtime/orbit-core.wasm']
  for (const dir of ['cloud/', 'app/src/main/assets/cloud/']) {
    for (const name of await readdir(new URL(dir, root))) {
      if (/\.(?:m?js|css|html)$/.test(name)) files.push(dir + name)
    }
  }
  const sha256 = {}
  for (const file of files) sha256[file] = createHash('sha256').update(await readFile(new URL(file, root))).digest('hex')
  return sha256
}

// Trust only the public key of this ephemeral TLS fixture. Keep browser CORS,
// preflight and CSP enforcement active between the distinct loopback origins.
async function certificate() {
  const dir = await mkdtemp(join(tmpdir(), 'wut-local-'))
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', 'key', '-out', 'cert'],
    { cwd: dir, stdio: 'ignore' })
    const cert = await readFile(join(dir, 'cert'))
    const publicKey = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })
    return { tls: { cert, key: await readFile(join(dir, 'key')) },
      fingerprint: createHash('sha256').update(publicKey).digest('base64') }
  } finally { await rm(dir, { recursive: true, force: true }) }
}

const hosts = []
const launches = []
async function addHost(tls) {
  const proxy = createServer(tls, (req, res) => {
    const upstream = request({ host: '127.0.0.1', port: host.server.address().port,
      method: req.method, path: req.url, headers: req.headers }, result => {
      res.writeHead(result.statusCode, result.headers)
      result.pipe(res)
    })
    upstream.on('error', () => res.destroy())
    res.on('close', () => upstream.destroy())
    req.pipe(upstream)
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const origin = 'https://127.0.0.1:' + proxy.address().port
  const key = randomBytes(32).toString('base64url')
  const options = config({ WUT_KEYS: key, WUT_ORIGIN: origin, WUT_PLAYER_ORIGINS: hosts[0]?.origin,
    WUT_CHROMIUM: process.env.WUT_CHROMIUM })
  options.sandbox = process.env.WUT_TEST_NO_SANDBOX !== '1'
  const host = createHost(options, args => {
    launches.push({ origin, signal: args.signal, game: args.game.id, audio: args.audio })
    return launchGame(args)
  })
  hosts.push({ origin, key, options, close() { proxy.close(); host.shutdown() } })
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
}

async function joinGames(page) {
  const perHost = streams > 2 ? 2 : 1
  for (let i = 0; i < streams; i++) {
    const host = hosts[Math.floor(i / perHost)]
    report.phase = 'start stream ' + (i + 1)
    if (i) await page.click('#tabs button:last-child')
    if (i % perHost === 0) {
      if (i) {
        await page.click('#change')
        if (!(await page.isVisible('#host'))) await page.click('#remote')
        await page.fill('#host', host.origin)
      }
      await page.fill('#key', host.key)
      await page.click('#login button.primary')
    }
    await page.click('#games button')
    await page.waitForFunction(n => sessions.size === n && !document.getElementById('play').hidden,
      i + 1, { timeout: 67000 })
    assert.equal(launches.length, i + 1)
    assert.equal(launches[i].origin, host.origin)
    assert.equal(launches[i].game, 'orbit-catch')
    assert.equal(launches[i].audio, false)
  }
  await page.selectOption('#layout', 'auto')
}

async function observe(page) {
  const ids = await page.evaluate(() => {
    // Keep direct references to detect even a visually seamless replacement.
    window.probes = [...sessions].map(s => {
      const probe = { s, pc: s.pc, video: s.video, channel: s.channel, inputs: [], seq: 0, usage: {} }
      s.channel.addEventListener('message', ({ data }) => {
        const msg = JSON.parse(data)
        // A legacy input ACK would mean the same gesture took a second path.
        if (msg.type === 'ack') probe.invalid = true
        if (msg.type === 'usage') probe.usage = { cpuPercent: msg.cpuPercent, pssMiB: msg.pssMiB }
      })
      return probe
    })
    // Observe real ordered batches after move coalescing. Count each command
    // only on a matching host ACK, without retaining keys, text or credentials.
    const request = window.post
    window.post = async (...args) => {
      const reply = await request(...args)
      const [origin, path, , body] = args
      if (path !== 'control') return reply
      const p = probes.find(({ s }) => s.serverId === origin && s.sessionId === body.sessionId)
      if (!p || reply?.sessionId !== body.sessionId || reply.seq !== body.seq ||
          body.seq !== p.seq + 1 || reply.results?.length !== body.commands.length ||
          !reply.results.every(result => result?.ok === true) ||
          !body.commands.every(c => c.op === 'game')) {
        window.invalidControl = true
      } else {
        p.seq = body.seq
        for (const c of body.commands) p.inputs.push({ type: c.type, down: c.down })
      }
      return reply
    }
    return probes.map(({ s }) => ({ sessionId: s.sessionId, serverId: s.serverId }))
  })
  assert.equal(ids.length, streams)
  assert.equal(new Set(ids.map(s => s.sessionId)).size, streams)
  assert.ok(ids.every(s => typeof s.sessionId === 'string' && s.sessionId))
  assert.deepEqual(ids.map(s => s.serverId), launches.map(s => s.origin))
  report.identities = ids
}

async function retained(page, count = streams) {
  assert.equal(await page.evaluate(() => {
    return new Set(probes.map(p => p.pc)).size === probes.length &&
      probes.every(({ s, video, pc, channel }) => sessions.has(s) && video.isConnected &&
        s.video === video && s.pc === pc && pc.connectionState === 'connected' &&
        s.channel === channel && channel.readyState === 'open' &&
        video.srcObject.getAudioTracks().length === 0 && video.srcObject.getVideoTracks().length === 1)
  }), true)
  assert.equal(await page.locator('#screen video:visible').count(), count)
  assert.equal(launches.length, streams)
  assert.ok(launches.every(l => !l.signal.aborted))
}

async function inputs(page) {
  report.inputs = []
  for (let index = 0; index < streams; index++) {
    report.phase = 'input stream ' + (index + 1)
    const { x, y } = await page.evaluate(i => {
      const rect = probes[i].video.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }, index)
    await page.touchscreen.tap(x, y)
    await page.keyboard.press('ArrowRight')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 15, y + 5, { steps: 3 })
    await page.mouse.up()
    // An empty batch list must never satisfy the wait. The final up follows
    // the touch, key pair and drag in this session's ordered control lane.
    await page.waitForFunction(i => window.invalidControl || probes.some(p => p.invalid) ||
      probes[i].inputs.some(c => c.type === 'up'), index)
    assert.ok(await page.evaluate(() => !window.invalidControl && probes.every(p => !p.invalid)))
    const received = await page.evaluate(() => probes.map(p => p.inputs))
    const commands = received.map(events => events.map(e => e.type))
    // Preserve only allowlisted event kinds if a trace assertion fails.
    // Never store key codes, coordinates, request bodies or text.
    const kinds = new Set(['tap', 'key', 'down', 'move', 'up', 'keep', 'release'])
    report.pendingTrace = commands.map(row => row.slice(0, 64).map(kind => kinds.has(kind) ? kind : 'other'))
    assert.match(commands[index].join(','), /^tap,key,key,down,(move,)+up$/)
    assert.deepEqual(received[index].filter(e => e.type === 'key').map(e => e.down), [true, false])
    report.inputs.push(commands[index])
    assert.deepEqual(commands, [...report.inputs, ...Array.from({ length: streams - index - 1 }, () => [])])
    delete report.pendingTrace
  }
}

async function layout(page) {
  report.phase = 'split, fullscreen, rotation and peer retention'
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport)
    await page.selectOption('#layout', String(streams))
    await retained(page)
    if (streams === 1) await page.click('#expand')
    else await page.selectOption('#layout', 'auto')
  }
  if (streams > 1) {
    await page.click('#expand')
    await retained(page, 1)
    await page.click('#expand')
    await retained(page)
    const box = () => page.locator('.tile.current').boundingBox()
    const original = await box()
    await page.click('#swap')
    const swapped = await box()
    assert.ok(original.x !== swapped.x || original.y !== swapped.y)
    await page.click('#resize')
    const resized = await box()
    assert.ok(resized.width > swapped.width || resized.height > swapped.height)
    await page.selectOption('#layout', 'custom')
    await page.fill('#columns', '1')
    await retained(page)
    await page.selectOption('#layout', 'auto')
  }
  await retained(page)
}

async function sample(page) {
  return page.evaluate(async () => Promise.all(probes.map(async ({ s, usage }) => {
    const r = [...(await s.pc.getStats()).values()].find(r => r.type === 'inbound-rtp' && r.kind === 'video')
    const { timestamp, frameWidth, frameHeight, framesDecoded, framesDropped, bytesReceived, packetsLost, packetsReceived } = r
    return { sessionId: s.sessionId, serverId: s.serverId, connection: s.pc.connectionState,
      timestamp, frameWidth, frameHeight, framesDecoded, framesDropped, bytesReceived, packetsLost, packetsReceived,
      ackMs: s.ack, ...usage }
  })))
}

async function measure(page) {
  report.phase = 'concurrent decoding'
  const minimum = minutes ? minutes * 60000 : 5000
  const baseline = await sample(page)
  const start = performance.now()
  report.checkpoints.push({ elapsedMs: 0, streams: baseline })
  for (let n = 1; ; n++) {
    const target = Math.min(minimum, n * 30000)
    await delay(Math.max(0, target + 250 - (performance.now() - start)))
    await retained(page)
    const previous = report.checkpoints.at(-1).streams
    const current = await sample(page)
    const elapsedMs = Math.floor(performance.now() - start)
    report.checkpoints.push({ elapsedMs, streams: current })
    assert.equal(current.length, streams)
    for (const [i, frame] of current.entries()) {
      assert.equal(frame.sessionId, baseline[i].sessionId)
      assert.equal(frame.serverId, baseline[i].serverId)
      assert.ok(frame.framesDecoded > previous[i].framesDecoded && frame.bytesReceived > previous[i].bytesReceived,
        'stream ' + (i + 1) + ' did not advance at checkpoint ' + n)
      assert.ok(frame.frameWidth && frame.frameHeight)
    }
    if (target === minimum) {
      report.durationMs = elapsedMs
      assert.ok(elapsedMs >= minimum)
      report.totals = current.map((frame, i) => {
        const seconds = (frame.timestamp - baseline[i].timestamp) / 1000
        assert.ok(seconds >= minimum / 1000)
        const frames = frame.framesDecoded - baseline[i].framesDecoded
        const bytes = frame.bytesReceived - baseline[i].bytesReceived
        return { sessionId: frame.sessionId, seconds, frames, bytes,
          decodedFps: frames / seconds, kbps: bytes * 8 / seconds / 1000 }
      })
      break
    }
    // Exercise live switches throughout the timed workload. Every stream
    // must keep decoding while the selected game and arrangement change.
    const tab = page.locator('#tabs button').nth(n % streams)
    await tab.evaluate(button => button.scrollIntoView({ inline: 'center' }))
    await tab.click()
    await page.selectOption('#layout', n % 2 || streams === 1 ? 'auto' : String(streams))
  }
}

// getStats() returns a Promise. Poll its resolved result on the Node side,
// never the truthiness of a Promise inside waitForFunction.
async function waitForFrames(page, check, args) {
  const timeout = performance.now() + 15000
  do {
    const result = await page.evaluate(check, args)
    if (result) return result
    await delay(100)
  } while (performance.now() < timeout)
  assert.fail('No resumed or surviving decoded frames')
}

async function recover(page) {
  report.phase = 'recovery after channel loss and failed signalling'
  const url = hosts[0].origin + '/api/resume'
  let interrupted = 0
  // Break a real data channel and fail its first signalling POST. This is
  // controlled fault injection, not a physical network handoff.
  await page.route(url, route => {
    interrupted++
    return route.abort('internetdisconnected')
  }, { times: 1 })
  const successful = page.waitForResponse(r => r.url() === url && r.request().method() === 'POST' && r.ok(),
    { timeout: 55000 })
  await page.evaluate(() => probes[0].channel.close())
  const response = await successful
  assert.equal(interrupted, 1)
  const { serverId, sessionId } = await response.json()
  assert.deepEqual({ serverId, sessionId }, report.identities[0])
  const frames = await waitForFrames(page, async () => {
    const { s, pc } = probes[0]
    if (s.pc === pc || s.pc.connectionState !== 'connected' || s.channel.readyState !== 'open') return false
    const r = [...(await s.pc.getStats()).values()].find(r => r.type === 'inbound-rtp' && r.kind === 'video')
    return r?.framesDecoded > 1 && r.framesDecoded
  })
  await page.evaluate(() => {
    const p = probes[0]
    p.pc = p.s.pc
    p.channel = p.s.channel
  })
  await retained(page)
  report.recovery = { interrupted, serverId, sessionId, frames, launches: launches.length }
}

async function stopOne(page) {
  report.phase = 'stop only the selected game'
  const before = await sample(page)
  const selected = await page.evaluate(() => probes.findIndex(p => p.s === active))
  assert.ok(selected >= 0)
  await page.click('#stop')
  const { signal } = launches[selected]
  if (!signal.aborted) await once(signal, 'abort', { signal: AbortSignal.timeout(10000) })
  assert.deepEqual(launches.map(l => l.signal.aborted), launches.map((_, i) => i === selected))
  report.survivors = await waitForFrames(page, async ({ selected, before }) => {
    if (sessions.size !== probes.length - 1 || probes[selected].video.isConnected) return false
    const survivors = []
    for (const [i, { s, pc }] of probes.entries()) {
      if (i === selected) continue
      if (!sessions.has(s) || pc !== s.pc || pc.connectionState !== 'connected') return false
      const r = [...(await pc.getStats()).values()].find(r => r.type === 'inbound-rtp' && r.kind === 'video')
      if (!(r?.framesDecoded > before[i].framesDecoded)) return false
      survivors.push({ sessionId: s.sessionId, frames: r.framesDecoded - before[i].framesDecoded })
    }
    return survivors
  }, { selected, before })
  assert.equal(report.survivors.length, streams - 1)
  report.stopped = before[selected].sessionId
}

let browser
try {
  report.phase = 'TLS and receiver setup'
  report.sha256 = await hashes()
  const { tls, fingerprint } = await certificate()
  for (let i = 0; i < (streams > 2 ? streams / 2 : streams); i++) await addHost(tls)
  const { executablePath, sandbox } = hosts[0].options
  browser = await chromium.launch({ executablePath, chromiumSandbox: sandbox,
    args: ['--ignore-certificate-errors-spki-list=' + fingerprint] })
  report.browser = browser.version()
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true, locale: 'en-US' })
  let errors = 0
  page.on('pageerror', () => errors++)
  await page.goto(hosts[0].origin)
  await joinGames(page)
  await observe(page)
  await retained(page)
  await inputs(page)
  await layout(page)
  await measure(page)
  await recover(page)
  await stopOne(page)
  assert.equal(errors, 0, 'unexpected receiver JavaScript errors')
  assert.deepEqual(await hashes(), report.sha256, 'source changed during run')
  report.phase = 'complete'
  report.status = 'passed'
} catch (error) {
  // Playwright errors may include values filled in input fields. Report the
  // failed phase and source line without recording form values or headers.
  report.failure = { type: error.name, line: /multiscreen\.mjs:(\d+)/.exec(error.stack)?.[1] }
  process.exitCode = 1
} finally {
  await browser?.close()
  for (const host of hosts) host.close()
  report.finished = new Date().toISOString()
  console.log(JSON.stringify(report, null, 2))
}
