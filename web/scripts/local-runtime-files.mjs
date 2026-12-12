import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Complete explicit production closure of the owned library and download UI.
// Test harnesses, evidence, Node tools and unrelated experiment pages stay out.
export const LOCAL_RUNTIME_FILES = Object.freeze([
  'runtime-library/index.html', 'runtime-library/style.css', 'runtime-library/main.mjs',
  'runtime-library/model.mjs', 'runtime-library/locks.mjs', 'runtime-library/store.mjs', 'runtime-library/runner.mjs',
  'runtime-coordinator/coordinator.mjs', 'runtime-coordinator/wasi-adapter.mjs', 'runtime-coordinator/wasi-worker.mjs',
  'wasi-packages/catalog.mjs', 'wasi-packages/validation.mjs', 'wasi-packages/store.mjs',
  'wasi-packages/packages/hello-1.0.0.wutpkg.json', 'wasi-packages/packages/hello-2.0.0.wutpkg.json',
  'wasi-preview1/console-host.mjs',
  'download-manager/index.html', 'download-manager/style.css', 'download-manager/icon.svg',
  'download-manager/main.mjs', 'download-manager/model.mjs', 'download-manager/store.mjs', 'download-manager/manager.mjs',
].sort());

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export function localRuntimeSnapshot() {
  const files = LOCAL_RUNTIME_FILES.map(path => {
    const source = join(root, 'experiments', path), info = lstatSync(source);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('Invalid local runtime source: ' + path);
    const bytes = readFileSync(source);
    return { path, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
  });
  const build = createHash('sha256').update(JSON.stringify(files.map(({ path, sha256 }) => ({ path, sha256 })))).digest('hex').slice(0, 24);
  return { build, entry: `local-runtime/${build}/runtime-library/`, files };
}
