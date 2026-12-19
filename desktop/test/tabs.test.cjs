'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const {TabStore, site, applyBounds} = require('../tabs.cjs')
const {resource} = require('../protocol.cjs')

function store(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wut-tabs-'))
  t.after(() => fs.rmSync(directory, {recursive:true, force:true}))
  return new TabStore(directory)
}
test('identical locations never share a profile across tabs or launcher profiles', t => {
  const saved = store(t)
  const id = randomUUID()
  const first = saved.create(id, 'https://example.org')
  const second = saved.create(randomUUID(), first.url, randomUUID())
  assert.notEqual(first.profileId, second.profileId)
  assert.notEqual(first.sessionId, second.sessionId)
  assert.throws(() => saved.create(id, first.url))
  const loaded = new TabStore(path.dirname(saved.file))
  assert.deepEqual(loaded.rows, saved.rows)
  saved.rows.delete(id)
  assert.notEqual(saved.create(id, first.url).profileId, first.profileId)
})
test('0.1.7 pre-release tabs keep their original partition and gain a durable session ID', t => {
  const saved = store(t)
  const old = saved.create(randomUUID(), 'https://example.org')
  delete old.sessionId
  saved.save()
  const {sessionId, ...row} = new TabStore(path.dirname(saved.file)).rows.get(old.id)
  assert.ok(sessionId)
  assert.deepEqual(row, old)
  const reopened = new TabStore(path.dirname(saved.file))
  assert.equal(reopened.rows.get(old.id).sessionId, sessionId)
  reopened.create(randomUUID(), old.url).sessionId = sessionId
  reopened.save()
  assert.throws(() => new TabStore(path.dirname(saved.file)), /session mapping/)
})
test('corrupt duplicate mappings fail closed and leave the old file intact', t => {
  const saved = store(t)
  const first = saved.create(randomUUID(), 'https://example.org')
  const second = saved.create(randomUUID(), first.url)
  second.profileId = first.profileId
  saved.save()
  const bytes = fs.readFileSync(saved.file)
  assert.throws(() => new TabStore(path.dirname(saved.file)))
  assert.deepEqual(fs.readFileSync(saved.file), bytes)
})
test('browser and bundled shell are disjoint', () => {
  for (const value of ['wut://app/', 'file:///etc/passwd', 'javascript:void(0)', 'https://a:b@example.org']) {
    assert.throws(() => site(value))
  }
  assert.ok(resource('wut://app/runtime/').endsWith(path.join('runtime','index.html')))
  for (const value of ['wut://other/', 'wut://app/%2e%2e%2fpasswords', 'https://example.org/']) {
    assert.equal(resource(value), undefined)
  }
})
test('split panes use device-independent pixels, clip oversized bounds and hide on switch', () => {
  const window = {webContents:{getZoomFactor:() => 1.5}, getContentBounds:() => ({width:800,height:600})}
  const view = {setBounds(box) { this.box = box }, setVisible(value) { this.visible = value }}
  applyBounds(view, {x:200,y:100,width:400,height:500}, window)
  assert.deepEqual(view.box, {x:300,y:150,width:500,height:450})
  assert.equal(view.visible, true)
  applyBounds(view, null, window)
  assert.equal(view.visible, false)
})

const {change, effective, hints, mediaHint, pressureTracker} = require('../local-quality.cjs')
test('local quality is isolated by launcher and origin with persistent tab overrides', t => {
  const saved = store(t)
  const row = saved.create(randomUUID(), 'https://example.org/game?test=1')
  const other = saved.create(randomUUID(), 'https://example.org/another')
  const separate = saved.create(randomUUID(), other.url, randomUUID())
  const origin = 'https://example.org'
  const normal = effective(saved.quality, row)
  const lower = {...normal, preset:'custom', fps:'5', saveData:true}
  change(saved, row, {origin, scope:'site', value:lower})
  assert.deepEqual(effective(saved.quality, other), lower)
  assert.deepEqual(effective(saved.quality, separate), normal)
  change(saved, other, {origin, scope:'tab', value:normal})
  const loaded = new TabStore(path.dirname(saved.file))
  assert.deepEqual(effective(loaded.quality, other), normal)
  assert.deepEqual(effective(loaded.quality, row), lower)
  assert.throws(() => change(saved, row, {origin:'https://other.org', scope:'tab', value:lower}))
  assert.throws(() => change(saved, row, {origin, scope:'tab', value:{...lower, fps:'0'}}))
  assert.deepEqual(effective(loaded.quality, {...row, url:'https://example.org:444'}), normal)
  assert.equal(hints({...lower, reduceBackground:true}, false, true).fps, 1)
  assert.equal(hints({...lower, reduceBackground:true, keepAlive:true}, false, true).fps, 5)
})
test('Save-Data affects only opted-in same-origin media reads', () => {
  const origin = 'https://example.org'
  const media = {url:origin+'/static.jpg', method:'GET', resourceType:'image', requestHeaders:{Accept:'image/*'}}
  assert.deepEqual(mediaHint(media, origin, true), {requestHeaders:{Accept:'image/*','Save-Data':'on'}})
  assert.deepEqual(mediaHint(media, origin, false), {})
  for (const patch of [{method:'POST'}, {resourceType:'webSocket'}, {resourceType:'xhr'},
    {resourceType:'script'}, {resourceType:'mainFrame'}, {url:'https://example.org.other.com/static.jpg'}]) {
    assert.deepEqual(mediaHint({...media, ...patch}, origin, true), {})
  }
})
test('desktop pressure recovery requires sustained fresh measurements', () => {
  const observe = pressureTracker()
  assert.equal(observe(.3, 99, false), false)
  assert.equal(observe(.3, 99, false), true)
  for (let i = 0; i < 8; ++i) assert.equal(observe(.3, 5, false), true)
  assert.equal(observe(.3, undefined, false), true)
  for (let i = 0; i < 8; ++i) assert.equal(observe(.3, 5, false), true)
  assert.equal(observe(.3, 5, false), false)
})

test('lazy restore serializes background work and abandons stale requests', t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const {EventEmitter} = require('node:events')
  const {restoreTabs} = require('../tabs.cjs')
  const saved = store(t)
  const live = new Map()
  const rows = Array.from({length:7}, () => saved.create(randomUUID(), 'https://example.org/'))
  const normal = effective(saved.quality, rows[0])
  for (const row of rows.slice(1)) saved.quality.set('tab/' + row.id, {...normal, keepAlive:true})
  const launches = []
  const queue = restoreTabs(saved, live, row => {
    launches.push(row.id)
    const webContents = new EventEmitter()
    webContents.isLoading = () => true
    const tab = {view:{webContents}}
    live.set(row.id, tab)
    return tab
  })
  queue.refresh()
  queue.refresh()
  // The visible pane takes priority over pending work.
  live.set(rows[1].id, {})
  t.mock.timers.tick(250)
  assert.deepEqual(launches, [rows[2].id])
  saved.rows.delete(rows[3].id)
  saved.quality.delete('tab/' + rows[4].id)
  t.mock.timers.tick(1000)
  assert.equal(launches.length, 1)
  const first = live.get(rows[2].id).view.webContents
  first.emit('did-stop-loading')
  assert.equal(first.listenerCount('destroyed'), 0)
  t.mock.timers.tick(250)
  assert.deepEqual(launches, [rows[2].id, rows[5].id])
  live.get(rows[5].id).view.webContents.emit('destroyed')
  queue.stop()
  t.mock.timers.tick(1000)
  assert.equal(launches.length, 2)
  assert.equal(saved.rows.get(rows[0].id).sessionId, rows[0].sessionId)
})

test('first, recycled and unavailable CPU readings are never interpreted as measurements', () => {
  const {processReadings} = require('../local-quality.cjs')
  const row = {pid:20, creationTime:5, memory:{workingSetSize:1200}, cpu:{percentCPUUsage:0}}
  const first = processReadings([row], new Map(), 4)
  assert.equal(first.get(20).cpu, undefined)
  assert.equal(first.get(20).kb, 1200)
  assert.equal(processReadings([row], first, 4).get(20).cpu, 0)
  assert.equal(processReadings([{...row, cpu:{percentCPUUsage:10}}], first, 4).get(20).cpu, 40)
  assert.equal(processReadings([{...row, creationTime:6}], first, 4).get(20).cpu, undefined)
  assert.equal(processReadings([row], first, 0).get(20).cpu, undefined)
})

test('Auto drawing hints shed hidden work and respond to device heat and GPU process CPU', t => {
  const original = effective(new Map(), store(t).create(randomUUID(), 'https://example.org/'))
  const auto = {...original, preset:'auto', fps:'auto', size:'auto'}
  assert.equal(hints(auto, false, true).fps, 15)
  assert.equal(hints({...auto, keepAlive:true}, false, true).fps, 30)
  assert.equal(hints(auto, false, false).fps, 30)
  assert.equal(hints(auto, false, false, true).fps, 20)
  assert.equal(hints(auto, true, false, true).fps, 10)
  assert.equal(hints(original, true, true).fps, 0)
  for (const signal of [['serious', 5], ['nominal', 90]]) {
    const observe = pressureTracker()
    assert.equal(observe(.6, 10, false, ...signal), false)
    assert.equal(observe(.6, 10, false, ...signal), true)
    for (let i = 0; i < 8; ++i) assert.equal(observe(.6, 10, false, 'nominal', 5), true)
    assert.equal(observe(.6, 10, false, 'nominal', 5), false)
  }
})

test('a library instance reopens only its own persistent partition', t => {
  const saved = store(t)
  const instance = randomUUID()
  const first = saved.create(randomUUID(), 'https://game.example', 'main', instance)
  const other = saved.create(randomUUID(), first.url, randomUUID(), instance)
  const clone = saved.create(randomUUID(), first.url, 'main', randomUUID())
  assert.equal(new Set([first, other, clone].map(row => row.profileId)).size, 3)
  assert.throws(() => saved.create(randomUUID(), first.url, 'main', instance))
  saved.rows.delete(first.id)
  saved.save()
  const reopened = new TabStore(path.dirname(saved.file)).create(randomUUID(), first.url, 'main', instance)
  assert.equal(reopened.profileId, first.profileId)
  assert.notEqual(reopened.sessionId, first.sessionId)
})

test('explicit close retires only its partition and a failed write preserves the binding', t => {
  const saved = store(t)
  const instance = randomUUID()
  const first = saved.create(randomUUID(), 'https://game.example', 'main', instance)
  const sibling = saved.create(randomUUID(), first.url, 'main', randomUUID())
  const write = saved.save
  saved.save = () => { throw Error('disk full') }
  assert.throws(() => saved.retire(first.id), /disk full/)
  assert.equal(saved.instances.get('main/' + instance), first.profileId)
  assert.equal(saved.rows.get(first.id), first)
  saved.save = write
  assert.equal(saved.retire(first.id), first)
  assert.equal(saved.retire(first.id), undefined)
  const restored = new TabStore(path.dirname(saved.file))
  assert.deepEqual(restored.rows.get(sibling.id), sibling)
  assert.equal(restored.rows.has(first.id), false)
  const replacement = restored.create(randomUUID(), first.url, 'main', instance)
  assert.notEqual(replacement.profileId, first.profileId)
  assert.notEqual(replacement.sessionId, first.sessionId)
})

test('page zoom returns to one without changing the size of another tab', () => {
  const { EventEmitter } = require('node:events')
  const { lockZoom } = require('../tabs.cjs')
  const page = Object.assign(new EventEmitter(), {
    zoom:2, isDestroyed:()=>false, getZoomFactor(){ return this.zoom },
    setZoomFactor(n){ this.zoom = n },
    async setVisualZoomLevelLimits(min,max){ this.limits=[min,max] }
  })
  lockZoom(page)
  assert.equal(page.zoom,1)
  assert.deepEqual(page.limits,[1,1])
  let blocked = 0
  const event={preventDefault(){blocked++}}
  page.zoom=1.5
  page.emit('zoom-changed',event)
  page.emit('before-input-event',event,{control:true,code:'Equal'})
  page.emit('before-input-event',event,{control:true,code:'KeyC'})
  assert.equal(blocked,2)
  assert.equal(page.zoom,1)
  page.zoom=0.8
  page.emit('did-finish-load')
  assert.equal(page.zoom,1)
})

test('a retained launcher partition cannot be borrowed by an unbound or foreign tab', t => {
  const saved = store(t)
  const first = saved.create(randomUUID(), 'https://owned.example/', 'main', 'retained')
  const original = {...first}
  for (const change of [{instance:undefined}, {launcherId:randomUUID()}, {instance:''}, {instance:'../retained'}]) {
    Object.assign(first, original, change)
    saved.save()
    const before = fs.readFileSync(saved.file)
    assert.throws(() => new TabStore(path.dirname(saved.file)), /instance binding/)
    assert.deepEqual(fs.readFileSync(saved.file), before)
  }
})
