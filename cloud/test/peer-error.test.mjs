import test, { after, before, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, webcrypto } from 'node:crypto'
import vm from 'node:vm'
import { chromium } from 'playwright-core'

const asset = name => new URL('../../app/src/main/assets/cloud/'+name,import.meta.url)
const hash = data => createHash('sha256').update(data).digest()

describe('WUT2 browser recovery', () => {
  // Keep cold Chromium startup separate from the worker's 15 s protocol budget.
  let browser, context, page
  before(async () => {
    const start = performance.now()
    browser = await chromium.launch({executablePath:process.env.WUT_CHROMIUM,chromiumSandbox:true})
    context = await browser.newContext()
    page = await context.newPage()
    console.log('Chromium fixture ready in',Math.round(performance.now()-start),'ms')
  }, {timeout:30000})
  after(() => browser?.close())

  test('browser worker forwards recovery only after authenticating the response to its exact request',
    {timeout:15000}, async () => {
    const origin = 'https://receiver.wut.invalid', relay = 'https://relay.example.org'
    const id = 'a'.repeat(64), ticket = 'b'.repeat(64)
    const keys = new Map([[hash(ticket).toString('hex'),ticket]])
    const info = {id,status:'Online',name:'Owned fixture',sessions:0,unbounded:true}
    let mode = 'recovering', previous
    await context.route(origin+'/**',async route => {
      const name = new URL(route.request().url()).pathname.slice(1)
      if (!name) return route.fulfill({contentType:'text/html',body:'<script src="direct-client.js"></script>'})
      if (!['direct-client.js','direct-worker.js'].includes(name)) return route.fulfill({status:404})
      return route.fulfill({contentType:'text/javascript',body:await readFile(asset(name))})
    })
    await context.route(relay+'/route/'+id,async route => {
      const headers = {'access-control-allow-origin':origin,'access-control-allow-methods':'POST',
        'access-control-allow-headers':'content-type'}
      if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers})
      const packet = route.request().postDataBuffer()
      const token = keys.get(packet.subarray(0,32).toString('hex'))
      assert.ok(token,'the fixture accepts only the ticket and its derived device grant')
      const key = direction => createHmac('sha256',Buffer.from(token,'hex')).update('WUT2|'+id+'|'+direction).digest()
      const decipher = createDecipheriv('aes-256-gcm',key('request'),packet.subarray(32,44))
      decipher.setAuthTag(packet.subarray(-16))
      const {body} = JSON.parse(Buffer.concat([decipher.update(packet.subarray(44,-16)),decipher.final()]))
      let result
      if (body.op==='pair') {
        const grant = hash(['wut-peer-v2','grant',id,ticket,body.seed].join('|')).toString('hex')
        keys.set(hash(grant).toString('hex'),grant)
        result = {ok:true,value:{...info,grant}}
      } else if (body.op==='info') result = {ok:true,value:info}
      else {
        if (mode==='http') return route.fulfill({status:503,headers,json:{error:'recovering'}})
        if (mode==='replayed') return route.fulfill({headers:{...headers,'content-length':String(previous.length)},body:previous})
        result = {ok:false,error:mode==='unknown' ? 'other' : 'recovering'}
      }
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm',key('response'),iv)
      cipher.setAAD(hash(packet))
      const answer = Buffer.concat([iv,cipher.update(JSON.stringify(result)),cipher.final(),cipher.getAuthTag()])
      if (body.op==='frame' && mode==='tampered') answer[answer.length-1] ^= 1
      if (body.op==='frame' && mode==='recovering') previous = answer
      return route.fulfill({headers:{...headers,'content-length':String(answer.length)},body:answer})
    })
    await page.goto(origin)
    const code = 'WUT2.'+Buffer.from(JSON.stringify({protocol:'wut-peer-v2',scope:'tabs',id,token:ticket,
      expires:Date.now()+300000,addresses:[],relay:true,seededGrant:true})).toString('base64url')
    assert.equal((await page.evaluate(({code,relay}) => window.WutDirect('pair',{peerCode:code,relay}),{code,relay})).id,id)
    await page.evaluate(id => window.WutDirect('select',id),id)
    const failure = () => page.evaluate(async id => {
      try { await window.WutDirect('session',{op:'frame',host:id}); return null }
      catch (error) { return {status:error.status ?? null,error:error.error ?? null} }
    },id)
    assert.deepEqual(await failure(),{status:503,error:'recovering'})
    for (mode of ['replayed','http','tampered','unknown']) {
      const result = await failure()
      assert.ok(result,mode+' must fail')
      assert.equal(result.error,null,mode+' cannot request an automatic reopen')
    }
  })
})

test('native worker forwards the bounded recovery enum but never creates it from status',async () => {
  const source = await readFile(asset('direct-worker.js'),'utf8')
  const id = 'a'.repeat(64)
  let reply
  const window = {WutPeer:{postMessage(value) {
    const {request,body} = JSON.parse(value)
    const answer = body.op==='info' ? {value:{id,status:'Online',sessions:0,unbounded:true}} : reply
    queueMicrotask(() => window.WutPeer.onmessage({data:JSON.stringify({request,...answer})}))
  }}}
  vm.runInNewContext(source,{window,document:{},location:{hostname:'wut-cloud.invalid'},crypto:webcrypto,
    fetch:async () => ({json:async () => [{id,peer:true}]}),performance,TextEncoder,TextDecoder,URL,
    setTimeout,clearTimeout})
  await window.WutDirect('select',id)
  reply = {status:503,error:'recovering'}
  await assert.rejects(window.WutDirect('session',{op:'frame',host:id}),error => error.error==='recovering')
  for (reply of [{status:503},{status:410},{status:503,error:'unknown'}]) {
    await assert.rejects(window.WutDirect('session',{op:'frame',host:id}),error => error.error===undefined)
  }
})
