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
