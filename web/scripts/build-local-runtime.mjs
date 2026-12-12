import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localRuntimeSnapshot } from './local-runtime-files.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url))), dist = join(root, 'dist');
const snapshot = localRuntimeSnapshot();
const chunks = await Promise.all((await readdir(join(dist, 'assets'))).filter(path => path.endsWith('.js')).map(path => readFile(join(dist, 'assets', path), 'utf8')));
if (!chunks.some(source => source.includes(snapshot.entry))) throw new Error('Built launcher and local runtime snapshot differ.');
await rm(join(dist, 'local-runtime'), { recursive: true, force: true });
for (const file of snapshot.files) {
  const output = join(dist, 'local-runtime', snapshot.build, file.path);
  await mkdir(dirname(output), { recursive: true }); await writeFile(output, file.bytes);
  if (createHash('sha256').update(await readFile(output)).digest('hex') !== file.sha256) throw new Error('Local runtime copy differs: ' + file.path);
}
console.log(`Local Runtime Lab ${snapshot.build}: ${snapshot.files.length} byte-exact allowlisted files.`);
