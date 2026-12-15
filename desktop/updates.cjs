'use strict'
// Authenticate the desktop manifest against the project's pinned production
// certificate. A GitHub release, a matching filename or a checksum alone is insufficient.
const { createHash, verify, X509Certificate } = require('node:crypto')
const { link, mkdtemp, open, rm } = require('node:fs/promises')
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
// A downgrade is a separate, user-selected download, never an automatic
// response to "check for updates". The signed installer version has no suffix.
function selectRelease(rows, version, channel) {
  if (!['stable','preview','previous'].includes(channel) || !semver.test(version) ||
      !Array.isArray(rows)) throw Error('Invalid update selection')
  let best
  for (const release of rows) {
    if (release?.draft !== false || typeof release.tag_name !== 'string' ||
        release.prerelease !== (channel === 'preview')) continue
    const tag = release.tag_name
    const next = tag.slice(1).replace(/-preview$/, '')
    if (!semver.test(next) || tag !== 'v' + next + (release.prerelease ? '-preview' : '')) continue
    if (channel === 'previous' ? !newer(version,next) : !newer(next,version)) continue
    if (!best || newer(next,best.version)) best = { release, version:next }
  }
  return best
}
async function checkUpdates({ version, platform, arch, channel = 'stable' }) {
  if (!['stable','preview','previous'].includes(channel)) throw Error('Invalid update channel')
  const endpoint = 'https://api.github.com/repos/' + repo + '/releases'
  const rows = channel === 'stable' ? [await readJson(endpoint + '/latest')] :
    await readJson(endpoint + '?per_page=20')
  const choice = selectRelease(rows, version, channel)
  if (!choice) return { available:false, version, verified:false, channel }
  const { release:latest, version:next } = choice
  const result = { available:true, version:next, tag:latest.tag_name, channel, verified:false,
    notes:typeof latest.body === 'string' ? latest.body.slice(0, 1200) : '' }
  if (arch !== 'x64' || !['win32', 'linux'].includes(platform)) return { ...result, reason: 'Unsupported platform' }
  const suffix = platform === 'win32' ? (process.env.PORTABLE_EXECUTABLE_FILE ? '-portable.exe' : '-setup.exe')
    : process.env.APPIMAGE ? '.AppImage' : '.deb'
  const file = 'wut-browser-' + next + suffix
  const base = 'https://github.com/' + repo + '/releases/download/' + latest.tag_name + '/'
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
  const update = await checkUpdates({ ...options, channel:options.expected?.channel })
  if (!update.available || !update.verified || update.digest !== options.expected?.digest ||
      update.file !== options.expected.file || update.tag !== options.expected.tag || update.size !== options.expected.size) throw new Error('No matching verified update')
  const directory = options.folder || await mkdtemp(join(tmpdir(), 'wut-update-'))
  const path = join(directory, update.file)
  try {
    const response = await fetch(update.url, { signal: AbortSignal.timeout(300000), credentials: 'omit' })
    if (!response.ok) throw new Error('Update unavailable')
    return await saveVerified(response.body, path, update.digest, update.size)
  } catch (error) {
    if (!options.folder) await rm(directory, { recursive: true, force: true })
    throw error
  }
}
module.exports = { selectRelease, checkUpdates, downloadUpdate, newer, authenticate, saveVerified }
