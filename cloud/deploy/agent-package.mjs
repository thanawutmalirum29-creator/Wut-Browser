// Offline agent package. The installer reads the detached signature and
// locally pinned key before parsing any package metadata or writing a file.
import { readFile, writeFile, mkdir, rename, realpath, mkdtemp } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { sign, verify, createPublicKey } from 'node:crypto'
import { execFileSync } from 'node:child_process'
const root = fileURLToPath(new URL('../../', import.meta.url))
const files = [
  'cloud/agent.mjs','cloud/host.mjs','cloud/updates.mjs','cloud/runtime.mjs','cloud/devices.mjs',
  'cloud/control.mjs','cloud/snapshot.mjs','cloud/orbit.js','cloud/package.json','cloud/package-lock.json',
  'web/public/runtime/orbit-worker.js','web/public/runtime/orbit-core.wasm','web/runtime-source/LICENSE'
]
export async function buildPackage(privateKey) {
  const data = {}
  for (const file of files) data[file] = (await readFile(resolve(root, file))).toString('base64')
  const { version } = JSON.parse(Buffer.from(data['cloud/package.json'], 'base64'))
  const payload = Buffer.from(JSON.stringify({ version, files: data }))
  return { payload, signature: sign(null, payload, privateKey) }
}
export function unpack(payload, signature, key) {
  const publicKey = createPublicKey(key)
  if (publicKey.asymmetricKeyType !== 'ed25519' || !verify(null, payload, publicKey, signature)) throw new Error('Signature rejected')
  const packageData = JSON.parse(payload)
  if (!/^\d+\.\d+\.\d+$/.test(packageData.version) || !files.every(f => typeof packageData.files[f] === 'string')) {
    throw new Error('Incomplete package')
  }
  return packageData
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , operation, file, keyFile, destination] = process.argv
  const key = await readFile(keyFile)
  if (operation === 'pack') {
    const { payload, signature } = await buildPackage(key)
    await writeFile(file, payload, { flag: 'wx' })
    await writeFile(file + '.sig', signature, { flag: 'wx' })
  } else if (operation === 'install') {
    const bundle = unpack(await readFile(file), await readFile(file + '.sig'), key)
    const base = await realpath(destination)
    const release = await mkdtemp(resolve(base, '.staging-'))
    for (const name of files) {
      const target = resolve(release, name)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(bundle.files[name], 'base64'), { flag: 'wx' })
    }
    execFileSync(process.platform === 'win32' ? process.execPath : 'npm',
      [...(process.platform === 'win32' ? [resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')] : []),
        'ci','--ignore-scripts','--omit=dev','--no-audit','--no-fund'], { cwd: resolve(release,'cloud') })
    // Switch only on the next service start. Preserve the old release and
    // active sessions. A failed install has not changed the active pointer.
    await rename(release, resolve(base, bundle.version))
    await writeFile(resolve(base, '.next'), bundle.version, { flag: 'wx', mode: 0o600 })
    await rename(resolve(base, '.next'), resolve(base, 'active'))
  } else throw new Error('Use pack FILE PRIVATE_KEY or install FILE TRUSTED_PUBLIC_KEY EXISTING_DIR')
}
