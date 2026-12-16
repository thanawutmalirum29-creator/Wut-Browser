import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { assets as receiver, networkFiles, withGateways } from './network.mjs';
import { readFile, readdir, writeFile, rm, mkdir, copyFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localRuntimeSnapshot } from './local-runtime-files.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const base = process.env.WUT_WEB_BASE || '/';
if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base)) throw new Error('Invalid WUT_WEB_BASE.');
// Copy the reviewed receiver from Android assets. The worker never caches live network requests.
await mkdir(join(dist, 'network'), { recursive: true });
for (const file of networkFiles) await copyFile(new URL(file, receiver), join(dist, 'network', file));
// Isolated scanner distribution only. Pin the operator-approved HTTPS
// origin before producing the offline manifest and its integrity digests.
const scanOrigin = process.env.WUT_SCAN_ORIGIN;
if (scanOrigin) {
  if (process.env.CF_PAGES || !/^https:\/\/wut-scan-qr\.[a-z0-9-]{1,63}\.workers\.dev$/.test(scanOrigin)) {
    throw new Error('Unexpected Wut scanner origin');
  }
  const networkPath = join(dist, 'network/network.json');
  const network = JSON.parse(await readFile(networkPath, 'utf8'));
  await writeFile(networkPath, JSON.stringify({ ...network, relay: scanOrigin }) + '\n');
}
// Pages redirects standalone HTML filenames. Cache the byte-identical canonical directory entry.
await copyFile(join(dist, 'network/unified.html'), join(dist, 'network/index.html'));
// The two channels share one SW scope. CI, signed archives and Pages
// include the digest-pinned release. Offline developers may supply the ZIP.
const packageStable = !scanOrigin && base === '/' && (process.env.WUT_STABLE_ARCHIVE ||
  process.env.CF_PAGES === '1' || process.env.GITHUB_ACTIONS === 'true');
const stable = packageStable ? JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3',
  [join(root, 'scripts/pack-stable.py')],{encoding:'utf8'})) : null;
const releaseChannel = process.env.WUT_WEB_CHANNEL || 'preview';
if (!['stable','preview'].includes(releaseChannel)) throw new Error('Invalid Wut Web release channel');
const channels = !scanOrigin && base === '/' ? { releaseChannel, version: JSON.parse(await readFile(join(root,'package.json'))).version, schema:1, stable } : null;
const entry = join(dist,'index.html');
const html = await readFile(entry,'utf8');
if (channels) await writeFile(entry,html.replace('</head>', '<script defer src="/update-center.js"></script></head>'));
const required = ['update-center.js', 'network/index.html', ...networkFiles.filter(file => !file.endsWith('.html')).map(file => 'network/' + file),
  'direct-host.json', 'direct-test/index.html', 'direct-test/test.js', 'direct-test/test.css',
  'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'icons/icon-512.png', 'icons/icon-maskable-512.png', 'lab/index.html', 'lab/style.css', 'lab/playground.js', 'diagnostics/index.html',
  'runtime/index.html', 'runtime/orbit-worker.js', 'runtime/orbit-core.wasm', 'runtime/orbit-core.json'];
const localRuntime = localRuntimeSnapshot();
for (const file of localRuntime.files) {
  const path = `local-runtime/${localRuntime.build}/${file.path}`;
  if (createHash('sha256').update(await readFile(join(dist, path))).digest('hex') !== file.sha256) throw new Error('Unqualified local runtime copy: ' + file.path);
  required.push(path);
}
async function walk(folder) {
  const result = [];
  for (const item of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, item.name);
    if (item.isDirectory()) result.push(...await walk(path));
    else if (item.isFile()) result.push(relative(dist, path).replaceAll('\\', '/'));
    else throw new Error('Non-file asset in build output.');
  }
  return result;
}
const generated = (await walk(join(dist, 'assets'))).filter(path => {
  if (!/^assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{6,}\.(?:js|css|woff2?|svg|png|webp)$/.test(path)) throw new Error(`Unexpected generated asset: ${path}`);
  return true;
});
const paths = [...required, ...generated].sort();
const assets = [];
for (const path of paths) {
  const bytes = await readFile(join(dist, path));
  // Pages redirects HTML filenames. Request the canonical route while hashing the exact file.
  const requestPath = path === 'index.html' ? base : path.endsWith('/index.html') ? base + path.slice(0, -'index.html'.length) : base + path;
  assets.push({ path: requestPath, integrity: 'sha256-' + createHash('sha256').update(bytes).digest('base64') });
}
const source = await readFile(join(root, 'public/sw-source.js'), 'utf8');
const build = createHash('sha256').update(JSON.stringify({assets,channels})).update(source).digest('hex').slice(0, 24);
const manifest = JSON.stringify({ schema: 1, build, base, assets }, null, 2) + '\n';
await writeFile(join(dist, 'shell-manifest.json'), manifest);
assets.push({ path: base + 'shell-manifest.json', integrity: 'sha256-' + createHash('sha256').update(manifest).digest('base64') });
const marker = '/*__WUT_SHELL__*/ null';
if (source.split(marker).length !== 2) throw new Error('Service worker build marker is ambiguous.');
await writeFile(join(dist, 'sw.js'), source.replace(marker, JSON.stringify({ schema: 1, build, base, assets, channels })));
await rm(join(dist, 'sw-source.js'), { force: true });
{
  const headers = await readFile(join(root, 'public/_headers'), 'utf8');
  await writeFile(join(dist, '_headers'), withGateways(headers).replace(/^\/(network\/direct-worker\.js|sw\.js|index\.html|shell-manifest\.json|assets\/\*)$/gm, base + '$1'));
}
console.log(`Offline shell ${build}: ${assets.length} exact local assets; manual activation only.`);
