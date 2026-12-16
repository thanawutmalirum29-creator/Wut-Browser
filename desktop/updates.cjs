'use strict'
// Authenticate the desktop manifest against the project's pinned production
// certificate. A GitHub release, a matching filename or a checksum alone is insufficient.
const { createHash, verify, X509Certificate } = require('node:crypto')
const { link, mkdtemp, open, rm, mkdir, lstat } = require('node:fs/promises')
const { createReadStream } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const repo = 'thanawutmalirum29-creator/Wut-Browser'
const signer = 'ed720ec7c91be313ee8ea4bc401e82aa1229abacd2353de7ebea0f49164aed71'
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const maxInstallerSize = 512 * 1024 ** 2
const semver = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/
function newer(remote, local) {
  if (typeof remote !== 'string' || typeof local !== 'string' || !semver.test(remote) || !semver.test(local)) return false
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
      typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Unexpected desktop manifest')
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
    const matches = latest.assets.filter(a => a.name === file)
    const [asset] = matches
    if (matches.length !== 1 || asset.digest !== 'sha256:' + digest || asset.state !== 'uploaded' ||
        asset.browser_download_url !== base + file || !Number.isSafeInteger(asset.size) ||
        asset.size < 1000000 || asset.size > maxInstallerSize) throw new Error('Release asset mismatch')
    return { ...result, verified: true, digest, file, size: asset.size, url: base + file }
  } catch {
    return { ...result, reason: 'Missing or invalid signed desktop release' }
  }
}
// Keep even a partially streamed executable inaccessible at its final path.
// Hard-link only verified bytes and never replace a file that already exists.
async function saveVerified(body, path, digest, size) {
  const partial = path + '.part'
  const handle = await open(partial, 'wx', 0o600)
  try {
    const hash = createHash('sha256')
    let length = 0
    try {
      for await (const bytes of body) {
        if ((length += bytes.length) > size || length > maxInstallerSize) throw new Error('Oversized update')
        hash.update(bytes)
        await handle.writeFile(bytes)
      }
      if (!length || length !== size || hash.digest('hex') !== digest) throw new Error('Update hash mismatch')
      if (path.endsWith('.AppImage')) await handle.chmod(0o700)
      await handle.sync()
    } finally { await handle.close() }
    await link(partial, path)
    return path
  } finally { await rm(partial, { force:true }) }
}
async function downloadUpdate(options) {
  const update = await checkUpdates(options)
  if (!update.available || !update.verified || update.digest !== options.expected?.digest ||
      update.file !== options.expected.file) throw new Error('No matching verified update')
  const directory = options.folder || await mkdtemp(join(tmpdir(), 'wut-update-'))
  await mkdir(directory, { recursive:true, mode:0o700 })
  return resumeVerified(update, join(directory, update.file))
}

async function sizeOf(file) {
  try {
    const state = await lstat(file)
    if (!state.isFile()) throw Error('Unsafe staging file')
    return state.size
  } catch (error) {
    if (error.code === 'ENOENT') return -1
    throw error
  }
}

async function intact(path, update) {
  if (await sizeOf(path) !== update.size) return false
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(path)) hash.update(bytes)
  return hash.digest('hex') === update.digest
}

// One private, digest-specific folder per release. A network failure leaves
// only a non-executable partial. Every retry re-authenticates the signed offer.
async function resumeVerified(update, path, request = fetch) {
  const { size, digest } = update
  if (!Number.isSafeInteger(size) || size < 1 || size > maxInstallerSize || !/^[a-f0-9]{64}$/.test(digest)) {
    throw Error('Invalid release')
  }
  if (await intact(path, update)) return path
  if (await sizeOf(path) >= 0) await rm(path)
  const part = path + '.part'
  let offset = Math.max(0, await sizeOf(part))
  if (offset > size) { await rm(part); offset = 0 }
  if (offset < size) {
    const headers = {'accept-encoding':'identity'}
    if (offset) headers.range = 'bytes=' + offset + '-'
    const response = await request(update.url, { headers, signal:AbortSignal.timeout(600000), credentials:'omit' })
    if (response.status === 200) offset = 0
    else if (response.status !== 206 || !offset || response.headers.get('content-range') !==
             'bytes ' + offset + '-' + (size - 1) + '/' + size) {
      await response.body?.cancel?.()
      throw Error('Invalid update range')
    }
    const handle = await open(part, offset ? 'a' : 'w', 0o600)
    try {
      for await (const bytes of response.body) {
        if ((offset += bytes.length) > size) throw Error('Overlong update')
        await handle.writeFile(bytes)
      }
      await handle.sync()
      if (offset !== size) throw Error('Incomplete transfer')
    } finally { await handle.close() }
  }
  if (!await intact(part, update)) {
    await rm(part)
    throw Error('Installer integrity failure')
  }
  await link(part, path)
  await rm(part)
  if (path.endsWith('.AppImage')) await require('node:fs/promises').chmod(path, 0o700)
  return path
}

function profile() {
  return readJson('https://github.com/' + repo + '/releases/latest/download/wut-update.json')
}

module.exports = { checkUpdates, downloadUpdate, newer, authenticate, saveVerified, resumeVerified, intact, profile }
