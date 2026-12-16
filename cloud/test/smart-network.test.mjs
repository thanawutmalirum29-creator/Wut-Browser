import test from 'node:test'
import assert from 'node:assert/strict'
import '../../app/src/main/assets/cloud/smart-network.js'

const settings = { mode: 'auto', height: 1080 }
test('small moving Android images stay responsive at mobile RTT without promoting hash-only replies', () => {
  const n = new WutNetwork()
  let now = 0
  const sample = (elapsed, bytes = 1800) => {
    n.sample({now:now+=500, elapsed, bytes, androidAuto:true})
    return n.snapshotPeriod(now, {sessions:1}, 1)
  }
  for (let i=0; i<6; i++) for (const ms of [145,174,134,200]) sample(ms)
  assert.equal(n.level,2)
  assert.equal(sample(175),200)
  assert.equal(n.snapshotPeriod(now,{sessions:2},1),500)
  assert.equal(n.snapshotPeriod(now,{},2),1000)
  assert.equal(sample(315),500)
  for (let i=0; i<4; i++) sample(120,0)
  assert.equal(sample(120,0),1000)
  assert.equal(sample(650),1000)
  sample(650)
  now+=8000
  sample(650)
  sample(650)
  assert.equal(n.level,0)
  now+=8000
  for (let i=0; i<12; i++) sample(140,0)
  assert.equal(n.level,0)
  for (let i=0; i<8; i++) sample(140,960)
  assert.equal(n.level,1)
  assert.equal(sample(145),200)
  assert.equal(n.plan(now,settings).height,240)
})
test('serial Android small-image motion uses the occupied slot without undoing resolution backoff', () => {
  const n = new WutNetwork()
  let now = 0
  const image = (elapsed,bytes=1800,extra={}) => {
    n.sample({now:now+=1000,elapsed,bytes,androidAuto:true,...extra})
    return n.snapshotPeriod(now,{sessions:1},1)
  }
  assert.equal(image(515),1000)
  for (const ms of [511,514,510,511,445,510,535,488,520,518,525]) assert.equal(image(ms),500)
  assert.equal(n.level,0)
  assert.equal(n.snapshotPeriod(now,{sessions:2},0),1000)
  assert.equal(n.snapshotPeriod(now,{cpuPercent:90},0),1000)
  assert.equal(n.snapshotPeriod(now,{sessions:1},2),1000)
  assert.equal(image(517,0),1000)
  assert.equal(image(522,10000),1000)
  assert.equal(image(552),1000)
  assert.equal(image(508),500)
  assert.equal(image(900),1000)
  assert.equal(image(504),1000)
  assert.equal(image(480,1800,{failed:true}),1000)
  for (let i=0;i<4;i++) assert.equal(image(510,1800,{androidAuto:false}),1000)
})

test('Fast hashes cannot erase a slow picture or trigger a burst on a slow link', () => {
  const n = new WutNetwork()
  n.sample({ now: 0, elapsed: 1100, bytes: 12000 })
  n.sample({ now: 100, elapsed: 50, bytes: 0 })
  n.interact(150)
  assert.equal(n.plan(180, settings).period, 1000)
  n.sample({ now: 200, elapsed: 50, bytes: 512 })
  assert.equal(n.level, 2)
  n.sample({ now: 2000, elapsed: 1100, bytes: 12000 })
  assert.equal(n.level, 1)
  n.sample({ now: 4000, elapsed: 1250, bytes: 0 })
  n.sample({ now: 6500, failed: true })
  n.sample({ now: 10500, elapsed: 70, bytes: 0 })
  assert.equal(n.level, 1, 'a neutral sample does not itself change a tier')
  n.sample({ now: 11500, elapsed: 300, bytes: 12000 })
  assert.equal(n.slow, 0)
  assert.equal(n.level, 1, 'a healthy full reply clears the slow evidence')
})

test('Quiet Auto caps image size without cycling on re-encoding, motion or manual changes', () => {
  const n = new WutNetwork()
  const sample = (now, bytes = 0) => n.sample({ now, elapsed: 100, bytes })
  sample(0, 12000)
  sample(1000)
  sample(2000)
  assert.equal(n.plan(2000, settings).height, 360)
  sample(3000)
  assert.deepEqual(n.plan(3000, settings), { height: 240, jpeg: 38, period: 3000 })
  assert.equal(n.plan(3000, { ...settings, mode: 'balanced' }).jpeg, 67)
  assert.equal(n.plan(3000, { ...settings, mode: 'custom', jpeg: 90 }).jpeg, 90)
  sample(6000, 6000)
  sample(7600)
  sample(9200, 6000)
  assert.equal(n.plan(9200, settings).height, 240)
  assert.equal(n.plan(9200, { ...settings, mode: 'balanced' }).height, 360)
  sample(10800, 6000)
  sample(12400, 6000)
  assert.equal(n.plan(12400, settings).height, 360)
  assert.equal(n.plan(12400, settings).jpeg, 67)
  for (let i = 1; i <= 3; i++) sample(12400 + 1000 * i)
  n.interact(15500)
  assert.equal(n.plan(15500, settings).height, 360)
  assert.equal(n.plan(15500, settings).period, 400)
})

test('Auto requires repeated evidence, cooldown and fresh full images for promotion', () => {
  const n = new WutNetwork()
  const at = (now, elapsed, bytes = 12000) => n.sample({ now, elapsed, bytes })
  assert.equal(n.goodput, undefined)
  at(0, 1200)
  assert.equal(n.level, 2)
  at(1500, 1200)
  assert.equal(n.plan(1500, settings).height, 240)
  for (let i = 0; i < 6; i++) at(2000 + i * 1000, 100)
  assert.equal(n.level, 1)
  at(10500, 100)
  assert.equal(n.level, 2)
  for (let i = 0; i < 10; i++) at(12000 + i * 3000, 65, 0)
  assert.equal(n.level, 2)
  assert.equal(n.plan(43000, settings).period, 3000)
  assert.ok(n.plan(43000, settings, {sessions: 2}).period > 3000)
  n.interact(43000)
  assert.equal(n.plan(43100, settings).period, 400)
  assert.equal(n.plan(46000, settings).period, 1000)
})

test('Slow or missing replies, device pressure and manual settings', () => {
  const n = new WutNetwork()
  n.sample({now:0, failed:true})
  n.sample({now:1000, failed:true})
  assert.equal(n.level, 1)
  assert.equal(n.goodput, undefined)
  for (const now of [10000,11000]) n.sample({ now, elapsed: 120, bytes: 80000, host: { freeMiB: 120 } })
  assert.equal(n.level, 0)
  for (const [mode, height, jpeg] of [['saver',144,38],['balanced',360,67],['high',720,82],['custom',1080,90]]) {
    const plan = n.plan(12000, { mode, height: 1080, jpeg: 90 })
    assert.equal(plan.height, height)
    assert.equal(plan.jpeg, jpeg)
  }
  assert.equal(n.plan(12000, { mode:'high', height:240 }).height, 240)
})

test('Five shaped payload rates with deterministic latency variation', () => {
  for (const kbps of [64, 128, 256, 512, 10000]) {
    const n = new WutNetwork()
    for (let i = 0; i < 16; i++) {
      n.sample({ now:i * 2000, elapsed:12000 * 8 / kbps + 40 + i % 2 * 20, bytes:12000 })
    }
    assert.equal(n.level, kbps < 160 ? 0 : kbps < 1000 ? 2 : 3)
    assert.ok(n.variation > 0)
  }
})

test('64/128/512 kbps presets budget real response bytes and keep pacing through a tap', () => {
  for (const [rate, height] of [[64, 144], [128, 240], [512, 360]]) {
    const n = new WutNetwork()
    const mode = 'kb' + rate
    const plan = n.plan(0, { mode, height: 720 })
    assert.equal(plan.height, height)
    assert.equal(plan.kbps, rate)
    n.charge(mode, 100, 48000)
    n.interact(101)
    assert.equal(n.wait(101, mode), Math.ceil((48000 + 512) * 8 / (rate * .75)) - 1)
    assert.equal(n.wait(101, 'auto'), 0)
    assert.equal(n.wait(12000, mode), 0)
    assert.equal(n.plan(200, { mode, height: 144 }).height, 144)
    assert.equal(new WutNetwork().wait(200, mode), 0)
  }
})

test('Android auto snapshots ramp up only with sustained motion and back off for static or slow links', () => {
  const n = new WutNetwork()
  assert.equal(n.snapshotPeriod(0,{}),200)
  for (let i = 1; i <= 4; i++) n.sample({now:i*200,elapsed:65,bytes:10000})
  assert.equal(n.snapshotPeriod(800,{sessions:1}),100)
  assert.equal(n.snapshotPeriod(800,{sessions:2}),200)
  assert.equal(n.snapshotPeriod(800,{cpuPercent:89}),1000)
  for (let i = 1; i <= 3; i++) n.sample({now:800+i*100,elapsed:30,bytes:0})
  assert.equal(n.snapshotPeriod(1100,{}),1000)
  n.interact(1200)
  assert.equal(n.snapshotPeriod(1200,{}),200)
  n.sample({now:1500,elapsed:950,bytes:12000})
  assert.equal(n.snapshotPeriod(1500,{}),1000)
})

test('Android resource feedback never speeds up a congested link or a quiet screen', () => {
  const n = new WutNetwork()
  for (let i=0; i<4; i++) n.sample({now:100*i,elapsed:70,bytes:24000})
  assert.equal(n.snapshotPeriod(400,{},0),100)
  assert.equal(n.snapshotPeriod(400,{},1),500)
  assert.equal(n.snapshotPeriod(400,{},2),1000)
  n.sample({now:500,elapsed:980,bytes:12000})
  assert.equal(n.snapshotPeriod(510,{},1),1000)
  for (let i=0; i<3; i++) n.sample({now:600+i*100,elapsed:30,bytes:0})
  assert.equal(n.snapshotPeriod(1100,{},1),1000)
})
