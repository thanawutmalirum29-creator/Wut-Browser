// The gateway is part of the distribution. Never use a player-provided origin in CSP.
import { readFileSync } from 'node:fs';

export const assets = new URL('../../app/src/main/assets/cloud/', import.meta.url);
export const networkFiles = ['unified.html', 'direct-worker.js', 'direct-client.js', 'unified.css', 'unified.js', 'smart-network.js', 'stream-budget.js', 'stream-controls.js', 'network.json', 'editor.js', 'keyboard.js'];

export function withGateways(header) {
  const { gateway, backup } = JSON.parse(readFileSync(new URL('network.json', assets), 'utf8'));
  const origins = new Set();
  for (const value of [gateway, backup]) {
    if (!value) continue;
    const url = new URL(value);
    if (url.origin !== value || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))) throw new Error('Invalid gateway origin');
    origins.add(value);
  }
  return header.replace("connect-src 'self';", ["connect-src 'self'", ...origins].join(' ') + ';');
}
