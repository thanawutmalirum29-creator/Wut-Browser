import test from 'node:test'
import assert from 'node:assert/strict'
import { command, result } from '../protocol.mjs'

test('Snapshot limits are optional and cannot widen the Host command', () => {
  const base = { op:'frame', host:'f'.repeat(64), id:crypto.randomUUID(), token:'a'.repeat(64) }
  assert.deepEqual(command(base), { op:'frame' })
  for (const capture of [{height:99999,jpeg:30},{height:144,jpeg:91},{height:240,jpeg:-1},'144',{}]) {
    assert.equal(command({...base,capture}), undefined)
  }
  const capture = {height:240,jpeg:50}
  assert.deepEqual(command({...base,capture:{...capture, token:'secret'}}), { op:'frame', capture })
  assert.equal(command({...base,capture,metadataOnly:true}), undefined)
})

test('Auto Fit accepts bounded CSS pane sizes without changing legacy requests', () => {
  const base = { op:'quality', host:'f'.repeat(64), id:crypto.randomUUID(), token:'a'.repeat(64) }
  const view = { width: 820, height: 1130 }
  const old = { op:'quality', height:360, fps:1 }
  assert.deepEqual(command(base), old)
  assert.deepEqual(command({...base,view:{...view,host:'evil'}}), {...old,view})
  for (const size of [{width:0,height:720}, {width:2048,height:2048}, {width:100.2,height:900},
    {width:2049,height:700}, {width:70,height:1200}, {}, '820']) {
    assert.equal(command({...base,view:size}), undefined)
  }
})

test('touch and scroll commands are bounded and carry only approved fields', () => {
  const base = { op:'control', host:'f'.repeat(64), id:crypto.randomUUID(), token:'a'.repeat(64), seq:1 }
  const read = data => command({ ...base, commands:[{ op:'game', ...data, extra:'discard' }] })
  const point = { x:0, y:1 }
  const wheel = { ...point, type:'wheel', dx:-2.5, dy:4096 }
  for (const data of [{ type:'keep' }, { type:'release' }, wheel,
    ...['touchStart','touchMove','touchEnd','touchCancel'].map(type => ({ ...point, type }))]) {
    assert.deepEqual(read(data), { op:'control', seq:1, commands:[{ op:'game', ...data }] })
  }
  for (const data of [{ ...point, type:'touchMove', x:-1 }, { ...point, type:'touchStart', y:1.1 },
    { ...point, type:'touch' }, { ...wheel, dx:Infinity }, { ...wheel, dy:4097 }, { ...wheel, dx:'1' }]) {
    assert.equal(read(data), undefined)
  }
})

test('control fences carry no command or edit and cannot skip malformed sequences', () => {
  const base = { op:'control', host:'f'.repeat(64), id:crypto.randomUUID(), token:'a'.repeat(64), sync:9 }
  const fence = command(base)
  assert.deepEqual(fence, { op:'control', sync:9 })
  for (const row of [{ seq:9 }, { commands:[] }, { sync:0 }, { sync:'9' }, { sync:2.1 }]) {
    assert.equal(command({ ...base,...row }), undefined)
  }
  assert.deepEqual(result(fence,{ seq:9, applied:true, text:'private' }), { seq:9, applied:true })
  assert.equal(result(fence,{ seq:8, applied:true }),undefined)
  assert.equal(result(fence,{ seq:9, applied:'false' }),undefined)
  const frame = { ...base, op:'frame', sync:undefined, tiles:true }
  assert.equal(command(frame),undefined)
  assert.deepEqual(command({ ...frame, region:true }),{ op:'frame', region:true, tiles:true })
})
