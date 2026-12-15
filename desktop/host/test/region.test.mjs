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
})
