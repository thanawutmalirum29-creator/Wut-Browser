import { execFileSync } from 'node:child_process';

// Cloudflare Pages runs npm run build immediately on main, before GitHub qualification.
// Only the immutable, post-verified production archive is eligible for the public site.
if (process.env.CF_PAGES === '1' && process.env.CF_PAGES_BRANCH === 'main') {
  execFileSync('python3', ['scripts/production.py'], {stdio:'inherit'});
} else {
  execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build:source'], {stdio:'inherit'});
}
