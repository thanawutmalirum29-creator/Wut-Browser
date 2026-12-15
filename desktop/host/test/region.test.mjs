import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { sessions } from '../sessions.mjs'
import { hostState } from '../state.mjs'
import { result } from '../../../cloud/public/protocol.mjs'

test('a small local change saves bytes and matches the complete capture, a lost base requests JPEG', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wut-region-'))
  let pool, page
  t.after(async () => {
    try { await pool?.stop() }
    finally { await rm(directory, { recursive:true, force:true, maxRetries:4 }) }
  })
  const url = 'https://region.example.test/'
  const session = randomBytes(32).toString('hex')
  pool = await sessions({ directory, store:await hostState(directory),
    executablePath:process.env.WUT_CHROMIUM || '/usr/bin/chromium',
    async onPage(view) {
      page = view
      await page.route(url, route => route.fulfill({ contentType:'text/html',
        body:'<!doctype html><style>body{background:repeating-linear-gradient(45deg,#135,#fed 7px)}</style><div style="width:24px;height:24px;background:black"></div>' }))
    }
  })
  const start = await pool.execute({ session, op:'open', url, height:360, fps:1 })
  assert.equal(start.region,true)
  assert.equal(start.tiles,true)
  const read = (known, region = true) => pool.execute({ session, op:'frame', region, known, capture:{ height:360, jpeg:70, fps:9 } })
  const first = await read()
  assert.ok(first.data.startsWith('/9j/'))
  const paint = async color => {
    await page.evaluate(color => { document.querySelector('div').style.background = color }, color)
    await page.waitForTimeout(145)
  }
  await paint('red')
  const changed = await read(first.hash)
  assert.ok(changed.patch)
  assert.equal(changed.patch.base, first.hash)
  assert.equal(await page.evaluate(() => typeof globalThis.reference), 'undefined')
  const cmd = { op:'frame', region:true, known:first.hash }
  assert.deepEqual(result(cmd,changed).patch, changed.patch)
  assert.equal(result({ ...cmd, region:false }, changed), undefined)
  assert.equal(result({ ...cmd, known:'wrong' }, changed), undefined)
  assert.equal(result(cmd, { ...changed, patch:{ ...changed.patch, width:1 } }), undefined)
  const full = await read(undefined,false)
  assert.equal(full.hash,changed.hash)
  const size = row => Buffer.byteLength(JSON.stringify(row))
  t.diagnostic(JSON.stringify({ full:size(full), region:size(changed), encodeMs:changed.encodeMs }))
  assert.ok(size(changed) < size(full))
  // Decode with the client image path, composite and check every channel.
  assert.equal(await page.evaluate(async ({first, changed, full}) => {
    const canvas = document.createElement('canvas')
    canvas.width = changed.patch.fullWidth
    canvas.height = changed.patch.fullHeight
    const ctx = canvas.getContext('2d')
    for (const row of [first,changed,full]) {
      const image = new Image()
      image.src = 'data:image/' + (row.patch ? 'png' : 'jpeg') + ';base64,' + row.data
      await image.decode()
      ctx.drawImage(image, row.patch?.x ?? 0, row.patch?.y ?? 0)
      if (row.patch) canvas.previous = canvas.toDataURL()
    }
    return canvas.toDataURL() === canvas.previous
  }, {first,changed,full}), true)
  assert.equal((await read(changed.hash)).data,null)
  await paint('blue')
  const missed = await read(first.hash)
  assert.ok(!missed.patch && missed.data.startsWith('/9j/'))
  await page.evaluate(() => { document.body.style.background = 'black' })
  await page.waitForTimeout(145)
  const large = await read(missed.hash)
  assert.ok(!large.patch && large.data.startsWith('/9j/'))

  await page.evaluate(() => { document.body.style.background = 'repeating-linear-gradient(45deg,#135,#fed 7px)' })
  await paint('lime')
  const base = await read()
  await page.evaluate(() => {
    const other = document.createElement('span')
    other.style.cssText = 'position:fixed;bottom:5px;right:4px;background:cyan;height:10px;width:10px'
    document.body.append(other)
  })
  await paint('magenta')
  const multi = { op:'frame', region:true, tiles:true, known:base.hash }
  const tiles = await pool.execute({ session,...multi,capture:{ height:360, jpeg:70, fps:9 } })
  assert.equal(tiles.tiles.length,2)
  assert.deepEqual(result(multi,tiles).tiles,tiles.tiles)
  assert.equal(result(cmd,tiles),undefined)
  assert.equal(result(multi,{...tiles,tiles:[tiles.tiles[0],tiles.tiles[0]]}),undefined)
  const fallback = await read(undefined,false)
  assert.equal(tiles.hash,fallback.hash)
  assert.ok(size(tiles) < size(fallback))
  t.diagnostic(JSON.stringify({ full:size(fallback), tiles:size(tiles), encodeMs:tiles.encodeMs }))
})

test('an input fence survives restart and retires a late edit without saving text', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wut-sync-'))
  let pool, page
  t.after(async () => {
    try { await pool?.stop() }
    finally { await rm(directory, { recursive:true, force:true, maxRetries:4 }) }
  })
  const url = 'https://fence.example.test/'
  const session = randomBytes(32).toString('hex')
  const start = async () => {
    pool = await sessions({ directory, store:await hostState(directory),
      executablePath:process.env.WUT_CHROMIUM || '/usr/bin/chromium',
      async onPage(view) {
        page = view
        await page.route(url, route => route.fulfill({ contentType:'text/html', body:'<input autofocus>' }))
      }
    })
    const info = await pool.execute({ session, op:'open', url, height:360, fps:1 })
    assert.equal(info.controlSync,true)
    await page.focus('input')
    return info.seq
  }
  const write = seq => pool.execute({ op:'control',session,seq,commands:[{op:'insert',text:'a'}] })
  const fence = sync => pool.execute({ op:'control',session,sync })
  assert.equal(await start(),0)
  assert.deepEqual(await fence(1),{seq:1,applied:false})
  await assert.rejects(write(1),/invalid/)
  await assert.rejects(fence(3),/invalid/)
  await write(2)
  assert.deepEqual(await fence(2),{seq:2,applied:true})
  assert.equal(await page.inputValue('input'),'a')
  assert.deepEqual(await fence(3),{seq:3,applied:false})
  await pool.stop({forget:false})
  assert.equal(await start(),3)
  await assert.rejects(write(3),/invalid/)
  assert.deepEqual(await fence(3),{seq:3,applied:false})
  assert.equal(await page.inputValue('input'),'')
  await write(4)
  assert.equal(await page.inputValue('input'),'a')
})
