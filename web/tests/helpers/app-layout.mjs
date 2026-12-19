import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const phone = {width:390,height:844};
const viewports = [[390,844],[844,390],[768,1024],[1024,768],[1180,820],[1280,870]];
const settle = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
const menu = async page => {
  await page.tap('#room-ball');
  await page.tap('#room-panel [data-quick-action="Menu"]');
};

export async function appLayout(browser, name, origin, output) {
  const options = {viewport:phone, hasTouch:true, isMobile:name !== 'firefox'};
  const context = await browser.newContext(options);
  context.setDefaultTimeout(7000);
  const errors = [];
  context.on('weberror', event => errors.push(event.error().message));
  // The CSS fallback must also support browsers without element fullscreen.
  await context.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', {value:false}));
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await page.waitForSelector('body.app-layout #room-ball');
    assert.equal(await page.getAttribute('html','lang'),'th');
    assert.equal(await page.getAttribute('html','data-theme'),'dark');
    assert.equal(await page.locator('.pane').count(),0);
    assert.doesNotMatch(await page.innerText('body'),/Orbit Catch|Runtime Lab/);
    const ball = page.locator('#room-ball');
    for (const [width,height] of viewports) {
      await page.setViewportSize({width,height});
      await settle(page);
      const plus = await page.locator('#new-tab').boundingBox();
      const address = await page.locator('#address').boundingBox();
      const grid = await ball.boundingBox();
      assert.ok(plus.width >= 40 && address.width > 80 && grid.width === 50);
      assert.ok(plus.y < address.y && Math.abs(plus.x+plus.width-width) < 16);
      const tablet = Math.min(width,height) >= 600;
      assert.ok(tablet ? address.y < 80 && grid.y > address.y+address.height :
        plus.y > height-110 && grid.y+grid.height < plus.y, 'Android toolbar position '+width+'×'+height);
      await page.screenshot({path:resolve(output,'start-'+width+'.png')});
    }
    await page.setViewportSize(phone);
    await settle(page);
    const start = await ball.boundingBox();
    await page.mouse.move(start.x+25,start.y+25);
    await page.mouse.down();
    await page.mouse.move(92,137,{steps:8});
    await page.mouse.up();
    const moved = await ball.boundingBox();
    assert.ok(moved.x < 120 && moved.y < 150);
    await page.reload();
    await ball.waitFor();
    await settle(page);
    const restored = await ball.boundingBox();
    assert.ok(Math.abs(restored.x-moved.x)<=1 && Math.abs(restored.y-moved.y)<=1);
    await page.tap('#new-tab');
    await page.locator('#new-apps').waitFor();
    await page.screenshot({path:resolve(output,'new-tab.png'),animations:'disabled'});
    assert.equal(await ball.isVisible(),false);
    await page.tap('#new-cloud');
    await page.waitForSelector('#direct-camera');
    assert.equal(await ball.isVisible(),false);
    await page.tap('#close-cloud');
    await menu(page);
    await page.screenshot({path:resolve(output,'menu.png')});
    for (const [key,control] of [['profiles','#new-profile'],['monitor','#metric-cores'],['library','[data-launch="wolvesville"]'],['settings','#language']]) {
      await page.tap('[data-menu='+key+']');
      await page.locator('#sub-panel '+control).waitFor();
      await page.screenshot({path:resolve(output,'panel-'+key+'.png')});
      await page.tap('#menu-back');
    }
    await page.tap('[data-menu=lab]');
    await menu(page);
    await page.tap('[data-menu=lab]');
    await page.waitForFunction(() => [...document.querySelectorAll('#panes iframe')].filter(f=>f.contentDocument?.getElementById('document')?.textContent).length===2);
    const documents = () => Promise.all(page.frames().filter(f=>f.url().includes('/lab/')).map(f=>f.innerText('#document')));
    const before = await documents();
    assert.equal(new Set(before).size,2);
    // Named layouts only reuse existing tabs. Switching and forgetting a
    // layout must not reload an iframe or discard a profile.
    await ball.tap();
    await page.locator('#room-panel').getByRole('button',{name:'แบ่งหน้าจอ',exact:true}).tap();
    await page.tap('[data-count="2"]');
    const workspaces = async () => { await menu(page); await page.tap('[data-menu=layouts]'); };
    await workspaces();
    await page.fill('#workspace-name','Pair');
    await page.tap('#save-workspace');
    await page.waitForSelector('#workspaces article');
    await page.screenshot({path:resolve(output,'workspace.png')});
    await page.tap('#sub-panel > form button:last-child');
    await page.locator('#pane-tabs button').nth(1).tap();
    assert.equal(await page.locator('.pane:visible').count(),1);
    await workspaces();
    await page.tap('#workspaces article button:first-of-type');
    assert.equal(await page.locator('.pane:visible').count(),2);
    await workspaces();
    await page.tap('#workspaces article button:last-of-type');
    await page.tap('#dialog-form button[type=submit]');
    await page.waitForSelector('#workspaces article',{state:'detached'});
    await page.tap('#sub-panel > form button:last-child');
    assert.deepEqual(await documents(),before);
    await page.locator('#pane-tabs button').nth(1).click({delay:650});
    await page.waitForSelector('#tab-actions');
    await page.click('#tab-actions button:first-of-type');
    await ball.tap();
    await page.getByRole('button',{name:'โหมดเกม',exact:true}).tap();
    await page.getByRole('button',{name:/เต็มจอพร้อมปุ่มลอย/}).tap();
    const switcher = page.locator('#tab-ball');
    await switcher.waitFor();
    assert.equal(await switcher.innerText(),'1');
    // Drag the numeric control onto the saved quick actions position. The
    // grid should get out of its way without selecting a tab or moving its pin.
    const target = await ball.boundingBox(), from = await switcher.boundingBox();
    await page.mouse.move(from.x+22,from.y+22);
    await page.mouse.down();
    await page.mouse.move(target.x+25,target.y+25,{steps:8});
    await page.mouse.up();
    const dropped = await switcher.boundingBox();
    assert.ok(Math.abs(dropped.x+22-target.x-25)<2 && Math.abs(dropped.y+22-target.y-25)<2,
      'numeric button followed the drag');
    for (const [width,height] of [[390,844],[844,390],[768,1024],[1024,768],[390,844]]) {
      await page.setViewportSize({width,height});
      await settle(page);
      const a = await switcher.boundingBox(), b = await ball.boundingBox();
      assert.ok(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y,
        'floating buttons overlap at '+width+'×'+height);
      assert.equal(await switcher.innerText(),'1');
    }
    assert.deepEqual(await documents(),before);
    await switcher.tap();
    await page.waitForFunction(() => document.querySelector('#tab-ball').textContent==='2');
    await switcher.click({delay:650});
    await switcher.waitFor({state:'hidden'});
    await page.waitForSelector('#new-tab');
    assert.deepEqual(await documents(),before);
    await page.close();
    if (name==='chromium') await fixedGame(context,origin);
    assert.deepEqual(errors,[]);
    console.log(name, browser.version(), 'Android start, iPad viewports, QR, sheets, drag, long press and fullscreen fallback passed');
  } finally { await context.close(); }
}

async function fixedGame(context,origin) {
  const game = 'https://www.wolvesville.com/?play';
  let loads=0;
  await context.route('https://www.wolvesville.com/**', route => {
    loads++;
    return route.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}</style><script>window.first=[innerWidth,innerHeight];window.points=[];onpointerdown=e=>points.push([e.clientX,e.clientY])</script>'});
  });
  const page = await context.newPage();
  await page.goto(origin);
  const open = async () => {
    await page.tap('#new-tab');
    await page.fill('#new-url',game);
    await page.check('input[name=target][value=local]');
    const navigation = page.waitForEvent('framenavigated',{predicate:f=>f.url()===game});
    await page.click('#dialog-form button[type=submit]');
    const frame = await navigation;
    await frame.waitForFunction(()=>!!window.first);
    assert.deepEqual(await frame.evaluate(()=>window.first),[360,800]);
    return frame;
  };
  const a = await open(), b = await open();
  const size = frame => frame.evaluate(()=>[innerWidth,innerHeight]);
  for (const [width,height] of [[360,640],[400,720],[360,800],[800,360]]) {
    await page.tap('#room-ball');
    await page.getByRole('button',{name:'เปลี่ยนขนาดจอ',exact:true}).tap();
    await page.getByRole('button',{name:new RegExp(width+' × '+height)}).tap();
    await b.waitForFunction(([w,h])=>innerWidth===w&&innerHeight===h,[width,height]);
    assert.deepEqual(await size(a),[360,800]);
    await settle(page);
    const rect = await page.locator('.pane:visible iframe').boundingBox();
    assert.ok(Math.abs(rect.width/rect.height - width/height)<0.01);
    for (const [x,y] of [[.02,.02],[.98,.02],[.98,.98],[.02,.98],[.5,.5]]) {
      await page.touchscreen.tap(rect.x+x*rect.width,rect.y+y*rect.height);
      const point = await b.evaluate(()=>window.points.pop());
      assert.ok(point && Math.abs(point[0]/width-x)<.014 && Math.abs(point[1]/height-y)<.014,'touch in logical game coordinates');
    }
  }
  await page.touchscreen.tap(5,5);
  assert.deepEqual(await b.evaluate(()=>window.points),[]);
  await page.tap('#room-ball');
  await page.locator('#room-panel').getByRole('button',{name:'แบ่งหน้าจอ',exact:true}).tap();
  await page.tap('[data-count="2"]');
  assert.equal(await page.locator('.pane:visible').count(),2);
  await page.setViewportSize({width:844,height:390});
  await page.locator('#pane-tabs button').nth(2).tap();
  await page.tap('#address');
  await page.waitForSelector('wut-keyboard:not([hidden])');
  const keyboard = await page.locator('wut-keyboard').boundingBox();
  const ball = await page.locator('#room-ball').boundingBox();
  assert.ok(!ball || ball.y+ball.height<=keyboard.y);
  assert.deepEqual(await size(a),[360,800]);
  assert.deepEqual(await size(b),[800,360]);
  assert.equal(loads,2);
  await page.close();
  const cold = await context.newPage();
  await cold.goto(origin);
  await cold.waitForSelector('#pane-tabs button:nth-child(3)');
  assert.equal(loads,2,'cold start waits for a user gesture');
  const navigation = cold.waitForEvent('framenavigated',{predicate:f=>f.url()===game});
  await cold.locator('#pane-tabs button').nth(2).tap();
  const restored = await navigation;
  await restored.waitForFunction(()=>!!window.first);
  assert.deepEqual(await restored.evaluate(()=>window.first),[800,360]);
  assert.equal(loads,3);
  console.log('Two local game fixtures, four presets, 20 touches, letterboxing, keyboard and cold start passed');
}
