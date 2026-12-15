import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assets as receiver, networkFiles, withGateways } from './scripts/network.mjs';
import { defineConfig } from 'vite';
import { localRuntimeSnapshot } from './scripts/local-runtime-files.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const desktop = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'));
const hostPin = JSON.parse(readFileSync(new URL('./public/direct-host.json', import.meta.url), 'utf8'));
if (!/^[a-f0-9]{40}$/.test(hostPin.revision) || !/^[a-f0-9]{64}$/.test(hostPin.sha256)) throw Error('Invalid Host pin');
const base = process.env.WUT_WEB_BASE || '/';
if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base)) throw new Error('WUT_WEB_BASE must be an absolute directory path ending in /.');
const localRuntime = localRuntimeSnapshot();
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy': withGateways("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; media-src 'self'; frame-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"),
};
export default defineConfig({
  base,
  plugins: [{
    name: 'wut-receiver',
    configurePreviewServer(server) {
      // Vite's global preview headers would override the dedicated worker CSP.
      server.middlewares.use((req, res, next) => {
        for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
        if (req.url?.split('?')[0] === base + 'network/direct-worker.js') {
          res.setHeader('Content-Security-Policy', "default-src 'none'; connect-src https: wss:; base-uri 'none'; object-src 'none'");
          res.setHeader('Cache-Control', 'no-cache');
        }
        next();
      });
    },
    configureServer(server) {
      server.middlewares.use(base + 'network', (req, res, next) => {
        const file = req.url?.slice(1);
        if (!file || !networkFiles.includes(file)) return next();
        const mime = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript'
          : file.endsWith('.json') ? 'application/json' : 'text/css';
        res.setHeader('Content-Type', mime + '; charset=utf-8');
        res.end(readFileSync(new URL(file, receiver)));
      });
    },
  }],
  define: { __DESKTOP_VERSION__: JSON.stringify(desktop.version), __HOST_REVISION__: JSON.stringify(hostPin.revision), __HOST_SHA__: JSON.stringify(hostPin.sha256), __APP_VERSION__: JSON.stringify(pkg.version), __LOCAL_RUNTIME_LAB_PATH__: JSON.stringify(base + localRuntime.entry) },
  build: { target: ['chrome109', 'firefox115', 'safari16.4'], sourcemap: false, assetsInlineLimit: 0,
    rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)),
      diagnostics: fileURLToPath(new URL('./diagnostics/index.html', import.meta.url)),
      runtime: fileURLToPath(new URL('./runtime/index.html', import.meta.url)) } } },
  server: { host: '127.0.0.1', strictPort: true },
  preview: { host: '127.0.0.1', strictPort: true },
});
