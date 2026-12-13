'use strict'
// Authenticate the desktop manifest against the project's pinned production
// certificate. A GitHub release, a matching filename or a checksum alone is insufficient.
const { createHash, verify, X509Certificate } = require('node:crypto')
const { mkdtemp, open, rm } = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const repo = 'thanawutmalirum29-creator/Wut-Browser'
const signer = 'ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71'
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const semver = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/
function newer(remote, local) {
  if (!semver.test(remote) || !semver.test(local)) return false
  const current = local.split('.').map(Number)
  for (const [index, n] of remote.split('.').map(Number).entries()) {
    if (n !== current[index]) return n > current[index]
  }
  return false
}
function authenticate(envelope, version, file, fingerprint = signer) {
  const cert = new X509Certificate(Buffer.from(envelope.certificate, 'base64'))
  const bytes = Buffer.from(envelope.payload, 'base64')
  if (sha256(cert.raw) !== fingerprint ||
      !verify('sha256', bytes, cert.publicKey, Buffer.from(envelope.signature, 'base64'))) {
    throw new Error('Unexpected desktop update signature')
  }
  const data = JSON.parse(bytes)
  const digest = data.files?.[file]
  if (data.format !== 'wut-desktop-v1' || data.version !== version ||
      !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Unexpected desktop manifest')
  return digest
}
async function readJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), credentials: 'omit' })
  if (!r.ok) throw new Error('Release check unavailable')
  const chunks = []
  let size = 0
  for await (const chunk of r.body) {
    if ((size += chunk.length) > 1024 * 1024) throw new Error('Oversized release data')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks))
}
async function checkUpdates({ version, platform, arch }) {
  const latest = await readJson('https://api.github.com/repos/' + repo + '/releases/latest')
  const next = latest.tag_name?.slice(1)
  if (latest.draft || latest.prerelease || latest.tag_name !== 'v' + next || !newer(next, version)) {
    return { available: false, version, verified: false }
  }
  const result = { available: true, version: next, verified: false }
  if (arch !== 'x64' || !['win32', 'linux'].includes(platform)) return { ...result, reason: 'Unsupported platform' }
  const suffix = platform === 'win32' ? (process.env.PORTABLE_EXECUTABLE_FILE ? '-portable.exe' : '-setup.exe')
    : process.env.APPIMAGE ? '.AppImage' : '.deb'
  const file = 'wut-browser-' + next + suffix
  const base = 'https://github.com/' + repo + '/releases/download/v' + next + '/'
  try {
    const envelope = await readJson(base + 'desktop-update.json')
    const digest = authenticate(envelope, next, file)
    const matches = latest.assets.filter(a => a.name === file && a.digest === 'sha256:' + digest)
    if (matches.length !== 1) throw new Error('Release asset mismatch')
    return { ...result, verified: true, digest, file, url: base + file }
  } catch {
    return { ...result, reason: 'Missing or invalid signed desktop release' }
  }
}
async function downloadUpdate(options) {
  const update = await checkUpdates(options)
  if (!update.available || !update.verified) throw new Error('No verified update')
  const directory = options.folder || await mkdtemp(join(tmpdir(), 'wut-update-'))
  const path = join(directory, update.file)
  try {
    const response = await fetch(update.url, { signal: AbortSignal.timeout(300000), credentials: 'omit' })
    if (!response.ok) throw new Error('Update unavailable')
    const handle = await open(path, 'wx', 0o600)
    const hash = createHash('sha256')
    let length = 0
    try {
      for await (const bytes of response.body) {
        if ((length += bytes.length) > 512 * 1024 ** 2) throw new Error('Oversized update')
        hash.update(bytes)
        await handle.writeFile(bytes)
      }
      if (!length || hash.digest('hex') !== update.digest) throw new Error('Update hash mismatch')
      if (path.endsWith('.AppImage')) await handle.chmod(0o700)
    } finally { await handle.close() }
    return path
  } catch (error) {
    if (!options.folder) await rm(directory, { recursive: true, force: true })
    throw error
  }
}
module.exports = { checkUpdates, downloadUpdate, newer, authenticate }
