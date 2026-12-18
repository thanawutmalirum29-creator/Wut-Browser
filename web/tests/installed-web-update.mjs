import { webTools } from './helpers/web-tools.mjs';
// Exercise a real installed shell across a worker fix with no version bump.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { engines, frozenBuild, selectEngines, shellReady, shellStatus, staticOrigin } from './local-runtime-support.mjs';

const dir = await mkdtemp(join(tmpdir(), 'wut-installed-'));
const current = await frozenBuild(resolve('dist'), join(dir, 'current'));
const version = JSON.parse(await readFile('package.json')).version;
const next = await frozenBuild(resolve('dist'), join(dir, 'patch'));
const source = await readFile('public/sw-source.js', 'utf8') + '\n// Owned same-version worker fix\n';
const { channels } = JSON.parse(/^const SHELL = (.+);$/m.exec(await readFile(join(next.snapshot, 'sw.js'), 'utf8'))[1]);
assert.equal(channels.version, version);
const { assets } = next.manifest;
const id = createHash('sha256').update(JSON.stringify({assets,channels})).update(source).digest('hex').slice(0,24);
assert.notEqual(id, current.manifest.build);
next.manifest.build = id;
const manifest = JSON.stringify(next.manifest,null,2) + '\n';
await writeFile(join(next.snapshot,'shell-manifest.json'), manifest);
const sri = 'sha256-' + createHash('sha256').update(manifest).digest('base64');
const config = { ...next.manifest, channels, assets:[...assets,{path:'/shell-manifest.json',integrity:sri}] };
await writeFile(join(next.snapshot,'sw.js'), source.replace('/*__WUT_SHELL__*/ null', JSON.stringify(config)));

for (const name of selectEngines(process.argv[2])) {
  const browser = await engines[name].launch({
    executablePath:process.env['WUT_TEST_' + name.toUpperCase() + '_EXECUTABLE'],
    ...(name === 'chromium' ? { chromiumSandbox:true } : {})
  });
  const server = await staticOrigin(current);
  try {
    const context = await browser.newContext({hasTouch:true, viewport:{width:1180,height:820}});
    await context.addInitScript(() => Object.defineProperty(navigator,'standalone',{value:true}));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',e => errors.push(e.message));
    const settings = async p => {
      await p.click('[data-nav=settings]');
      await p.waitForSelector('#web-build');
    };
    const expectStatus = text => page.waitForFunction(text =>
      document.querySelector('#web-update-status').textContent.includes(text), text);
    await page.goto(server.origin);
    await shellReady(page,current.manifest.build);
    await page.reload();
    await webTools(page, true);
    await page.click('#add-site');
    await page.fill('#site-name','Keep this bookmark');
    await page.fill('#site-url',server.origin+'/lab/');
    await page.click('#dialog-form button[type=submit]');
    await settings(page);
    await page.selectOption('#language','th');
    const box = await page.locator('#web-updates #check-update').boundingBox();
    assert.ok(box.y > 0 && box.y + box.height < 820);
    assert.equal(await page.innerText('#web-build'),version+' · บิลด์ '+current.manifest.build.slice(0,8));
    await page.click('#check-update');
    await expectStatus('บิลด์ล่าสุดแล้ว');
    await server.stop();
    await page.click('#check-update');
    await expectStatus('ตรวจอัปเดตไม่ได้');
    await server.start();
    const sibling = await context.newPage();
    await sibling.goto(server.origin);
    await settings(sibling);
    await sibling.evaluate(() => { window.ownedPage = true; });
    await page.evaluate(async build => {
      const cache = await caches.open('wut-web-shell:/:' + build);
      await cache.put('/icons/icon-192.png',new Response('damaged'));
    }, current.manifest.build);
    server.setBuild(next);
    await page.click('#check-update');
    await page.waitForSelector('#web-updates #apply-update');
    const requests = server.requests.filter(r => r.shell === id).map(r => r.path);
    assert.ok(requests.includes('/icons/icon-192.png'), 're-fetch a damaged file');
    assert.ok(requests.includes('/network/direct-worker.js'), 'refresh network policy');
    assert.ok(!requests.includes('/icons/icon-512.png'), 'reuse a verified file');
    assert.ok(!requests.some(path => path.startsWith('/assets/')), 'reuse matching hashed assets');
    await page.click('#apply-update');
    await page.click('#dialog [data-cancel]');
    assert.equal((await shellStatus(page,'waiting')).build,id);
    assert.equal((await shellStatus(page)).build,current.manifest.build);
    await page.click('#apply-update');
    await Promise.all([page.waitForEvent('domcontentloaded'),page.click('#dialog-form button[type=submit]')]);
    await shellReady(page,id);
    await page.locator('.card').filter({hasText:'Keep this bookmark'}).waitFor();
    await settings(page);
    assert.equal(await page.inputValue('#language'),'th');
    assert.equal(await page.innerText('#web-build'),version+' · บิลด์ '+id.slice(0,8));
    await sibling.waitForSelector('#web-reload');
    assert.equal(await sibling.evaluate(() => window.ownedPage),true);
    sibling.once('dialog',dialog => dialog.accept());
    await Promise.all([sibling.waitForEvent('domcontentloaded'),sibling.click('#web-reload')]);
    await settings(sibling);
    assert.ok((await sibling.innerText('#web-build')).endsWith(id.slice(0,8)));
    assert.deepEqual(errors,[]);
    console.log(name,'installed app passed',version,current.manifest.build,'→',id);
  } finally { await browser.close(); await server.stop(); }
}
