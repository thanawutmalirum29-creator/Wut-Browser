import { registerHooks } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = '/workspace/scratch/7b31a3e72acd/Wut-Browser-legacy-input-lease/'
const baseline = '/workspace/scratch/7b31a3e72acd/Wut-Browser-android-evidence-bc3960a'
const paths = new Set(['cloud/host.mjs', 'cloud/server.mjs', 'cloud/snapshot.mjs'])
registerHooks({ load(url, context, next) {
  if (url.startsWith('file:')) {
    const path = fileURLToPath(url)
    const relative = path.startsWith(root) ? path.slice(root.length) : ''
    if (paths.has(relative)) return { format: 'module', shortCircuit: true,
      source: execFileSync('git', ['show', 'bc3960a2084a55c8ece19bce98538d1b87dd790c:' + relative], { cwd: baseline, encoding: 'utf8' }) }
  }
  return next(url, context)
} })
