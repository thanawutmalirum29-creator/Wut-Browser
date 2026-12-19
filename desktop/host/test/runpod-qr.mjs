import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { firefox } from 'playwright-core'
import { authority } from '../peer.mjs'
import { invitationImage } from '../runpod-pairing.mjs'

test('QR fits the PNG viewer and only appears inline if both terminal dimensions fit', () => {
  const {code} = authority({}).issue(['10.1.1.1'], true, 'f'.repeat(64))
  const {png, lines} = invitationImage(code, {columns:104, rows:33})
  assert.equal(lines.length, 0)
  const width = png.readUInt32BE(16)
  assert.equal(width, png.readUInt32BE(20))
  assert.ok(width >= 300 && width <= 400)
  assert.equal(invitationImage(code, {columns:70, rows:90}).lines.length, 0)
  assert.equal(invitationImage(code, {}).lines.length, 0)
  const large = invitationImage(code, {columns:120, rows:60})
  assert.equal(large.lines.length, Math.ceil(width/8))
  assert.deepEqual(large.png, png)
})

test('two overlapping RunPod frame requests complete without a busy error', async t => {
  process.env.WUT_POD_BROWSER = 'firefox'
  const { sessions } = await import('../sessions.mjs')
  const { hostState } = await import('../state.mjs')
  const directory = await mkdtemp(join(tmpdir(),'wut-poll-'))
  const url = 'https://owned.example.test/'
  const session = randomBytes(32).toString('hex')
  const pool = await sessions({directory, store:await hostState(directory), executablePath: firefox.executablePath(),
    async onPage(page) {
      await page.route(url, r => r.fulfill({contentType:'text/html',body:'<title>Frame</title>OK'}))
    }})
  t.after(async () => { await pool.stop(); await rm(directory,{recursive:true,force:true}) })
  await pool.execute({op:'open',session,url,height:360,fps:1})
  const frame = {session,op:'frame'}
  const [image,meta] = await Promise.all([pool.execute(frame),pool.execute({...frame,metadataOnly:true})])
  assert.ok(image.data)
  assert.equal(meta.title,'Frame')
  assert.equal(meta.data,undefined)
})
