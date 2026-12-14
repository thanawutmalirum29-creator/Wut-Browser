import test from 'node:test'
import assert from 'node:assert/strict'
import { command } from '../protocol.mjs'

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
