import { request } from 'node:http'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { config } from '../server.mjs'
import { monitor } from '../runtime.mjs'

const env = process.env
const opts = config(env)
const cmd = process.argv[2]
const secret = name => env[name] ?? readFileSync(env[name + '_FILE'], 'utf8').trim()
async function local(drain) {
  const origin = opts.publicOrigin ?? 'http://127.0.0.1:' + opts.port
  const token = drain ? secret('WUT_DRAIN_KEY') : secret('WUT_KEYS').split(',')[0]
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: '127.0.0.1', port: opts.port, path: drain ? '/internal/drain' : '/api/health',
      method: 'POST', signal: AbortSignal.timeout(4000), headers: {
        Host: new URL(origin).host, ...(drain ? {} : { Origin: origin }),
        'Content-Type': 'application/json', Authorization: 'Bearer ' + token
      }
    }, res => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', part => { raw += part })
      res.on('error', reject)
      res.on('end', () => {
        try {
          const data = JSON.parse(raw)
          if (res.statusCode !== 200 || data.serverId !== origin || !(drain ? data.draining : data.ready)) {
            throw new Error('Runtime unavailable or busy')
          }
          resolve()
        } catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.end(JSON.stringify(drain ? { id: opts.runtime.machineId, minIdle: 0 } : {}))
  })
}

async function preflight() {
  const settings = await opts.settings()
  if (settings.update.stale) throw new Error('Invalid update file')
  const browser = await chromium.launch({ executablePath: opts.executablePath, chromiumSandbox: true,
    env: { PATH: env.PATH, HOME: env.HOME, LANG: 'en_US.UTF-8' } })
  try {
    const page = await browser.newPage()
    await page.route('https://check.wut.invalid/', route => route.fulfill({ contentType: 'text/html', body: '<title>Wut</title>' }))
    await page.goto('https://check.wut.invalid/')
    const rtc = await page.evaluate(() => ({
      capture: typeof navigator.mediaDevices?.getDisplayMedia === 'function',
      codecs: RTCRtpSender.getCapabilities('video')?.codecs.map(c => c.mimeType)
    }))
    if (!rtc.capture || !rtc.codecs?.length) throw new Error('No WebRTC')
    console.log(JSON.stringify({ ...await monitor(opts.executablePath)(), rtc,
      maxHeight: opts.maxHeight, maxFps: opts.maxFps, sandbox: true }))
  } finally { await browser.close() }
}

try {
  if (cmd === 'preflight') await preflight()
  else if (cmd === 'health' || cmd === 'drain') await local(cmd === 'drain')
  else throw new Error('Unknown action')
} catch {
  console.error('Runtime check failed. Check configuration, Chromium sandbox, resources and active sessions.')
  process.exitCode = 1
}
