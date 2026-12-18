'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const vm = require('node:vm')
const { peers } = require('../vault.cjs')

function vault(t) {
  const root = mkdtempSync(join(tmpdir(), 'wut-peer-'))
  t.after(() => rmSync(root, {recursive:true, force:true}))
  const storage = {isEncryptionAvailable:() => true, getSelectedStorageBackend:() => 'gnome_libsecret',
    encryptString:text => Buffer.from(text).reverse(), decryptString:bytes => Buffer.from(bytes).reverse().toString()}
  return { root, storage }
}

test('Desktop reopens a sealed pending WUT2 grant without the QR, even after losing both replies', async t => {
  const { authority, parseCode, seal, open } = await import('../host/peer.mjs')
  const host = authority({metrics: () => ({name:'Phone', unbounded:true, sessions:0, freeMiB:0})})
  const {root, storage} = vault(t)
  let drop = true, pairs = 0
  const send = async (row, body) => {
    if (body.op === 'pair') pairs++
    const packet = seal(row, { at:Date.now(), body })
    const reply = await host.processPacket(packet)
    if (drop) throw Error('connection lost')
    return open(row, reply, packet).value
  }
  const ticket = host.issue(['192.168.1.2']).code
  const original = peers(root, storage, send)
  const failed = await original('pair', ticket)
  assert.equal(failed.status, 'Unreachable')
  const id = host.id
  const bytes = readFileSync(join(root, 'peer-hosts.enc'))
  assert(!bytes.includes(ticket) && !bytes.includes(parseCode(ticket).token))
  assert.equal((await original('saved'))[0].persistent, true)
  drop = false
  const reopened = peers(root, storage, send)
  const recovered = await reopened('inspect', id)
  assert.equal(recovered.status, 'Online')
  assert.equal(recovered.name, 'Phone')
  assert.equal(pairs, 1)
  assert(!('token' in recovered) && !('addresses' in recovered))
  await reopened('rename', {id,alias:'มือถือ'})
  assert.equal((await reopened('metrics', id)).name, 'มือถือ')
  assert.equal((await reopened('select', 'auto')).id, id)
  assert.equal((await peers(root, storage, send)('list'))[0].name, 'มือถือ')
  await reopened('forget', id)
  assert.deepEqual(await peers(root, storage, send)('list'), [])
})

test('an offline rescan of the same reusable QR cannot replace a trusted grant', async t => {
  const { authority, seal, open } = await import('../host/peer.mjs')
  const host = authority({metrics:()=>({name:'Phone', unbounded:true, sessions:0})})
  const {root,storage} = vault(t)
  let offline = false, pairs = 0
  const send = async (row,body) => {
    if (body.op==='pair') pairs++
    if (offline) throw Error('offline')
    const packet = seal(row,{at:Date.now(),body})
    return open(row,await host.processPacket(packet),packet).value
  }
  const {code} = await host.issueReusable(require('node:crypto').randomUUID(),['192.168.1.2'])
  const api = peers(root,storage,send)
  const a = await api('pair',code)
  assert.equal(a.status,'Online')
  offline = true
  assert.equal((await api('pair',code)).status,'Unreachable')
  offline = false
  const restarted = peers(root,storage,send)
  const recovered = await restarted('pair',code)
  assert.equal(recovered.status,'Online')
  assert.equal(recovered.device,a.device)
  assert.equal(pairs,1)
})

test('Forgetting a pending WUT2 host wins over a delayed success', async t => {
  const { authority } = await import('../host/peer.mjs')
  const host = authority({})
  const {root, storage} = vault(t)
  let release, started
  const inspecting = new Promise(resolve => { started = resolve })
  const pending = new Promise(resolve => { release = resolve })
  const transport = async row => {
    if (row.expires) throw Error('lost')
    started()
    await pending
    return {id:row.id,status:'Online',name:'Lost',sessions:0}
  }
  const api = peers(root,storage,transport)
  const pair = api('pair',host.issue(['192.168.1.2']).code)
  await inspecting
  assert.equal(await api('forget',host.id), true)
  release()
  assert.equal((await pair).status, 'Unreachable')
  assert.deepEqual(await peers(root,storage,transport)('saved'), [])
})

test('WUT2 retries, health checks and tab metrics stay on the desktop bridge', async () => {
  const source = readFileSync(join(__dirname,'../../app/src/main/assets/cloud/direct-client.js'),'utf8')
  const id = 'a'.repeat(64)
  const ops = []
  const peer = async (op, value) => {
    ops.push(op)
    if (op !== 'pair') assert.equal(value, id)
    return {id, status:op === 'pair' ? 'Unreachable' : 'Online'}
  }
  const window = {parent:{wutDesktop:{peer}}}
  vm.runInNewContext(source, {window, location:{protocol:'wut:'}, performance})
  await assert.rejects(window.WutDirect('pair','WUT2.fake'), {reason:'peer'})
  for (const op of ['retry','inspect','select','metrics']) assert.equal((await window.WutDirect(op,id)).status,'Online')
  assert.deepEqual(ops, ['pair','inspect','inspect','select','metrics'])
  // The Pages client now supports WUT2. Even with a parent exposing a
  // desktop bridge, an HTTPS document must pair through its own worker.
  const web = {parent:window.parent}
  class Worker {
    constructor(script) { assert.equal(script,'direct-worker.js') }
    postMessage({id,op,value}) {
      assert.equal(op,'pair')
      assert.equal(value.peerCode,'WUT2.fake')
      assert.equal(value.relay,'https://relay.example')
      this.onmessage({data:{id,failed:true,reason:'peer'}})
    }
  }
  const document = {getElementById: id => id === 'peer-relay' ? {value:' https://relay.example '} : null}
  vm.runInNewContext(source, {window:web,location:{protocol:'https:'},document,Worker})
  await assert.rejects(web.WutDirect('pair','WUT2.fake'), {reason:'peer'})
  assert.deepEqual(ops, ['pair','inspect','inspect','select','metrics'])
})

test('desktop session bridge preserves typed recovery and never infers it from exception text', async t => {
  const { authority, seal, open, PeerRejection } = await import('../host/peer.mjs')
  const host = authority({metrics:() => ({name:'Phone',unbounded:true,sessions:0,freeMiB:0})})
  const {root,storage} = vault(t)
  let failure
  const api = peers(root,storage,async (row,body) => {
    if (body.op==='frame') throw failure
    const packet = seal(row,{at:Date.now(),body})
    return open(row,await host.processPacket(packet),packet).value
  })
  await api('pair',host.issue(['192.168.1.2']).code)
  const request = {op:'frame',host:host.id}
  failure = new PeerRejection('recovering')
  assert.deepEqual(await api('session',request),{status:503,error:'recovering'})
  failure = Error('recovering')
  assert.deepEqual(await api('session',request),{status:503})
  failure = new PeerRejection('gone')
  assert.deepEqual(await api('session',request),{status:410})

  const source = readFileSync(join(__dirname,'../../app/src/main/assets/cloud/direct-client.js'),'utf8')
  let response
  const peer = async op => op==='select' ? {id:host.id,status:'Online'} : response
  const window = {parent:{wutDesktop:{peer}}}
  vm.runInNewContext(source,{window,location:{protocol:'wut:'},performance})
  await window.WutDirect('select',host.id)
  response = {status:503,error:'recovering'}
  await assert.rejects(window.WutDirect('session',request),error => error.error==='recovering' && error.status===503)
  for (response of [{status:503},{status:410},{status:503,error:'other'}]) {
    await assert.rejects(window.WutDirect('session',request),error => error.error===undefined)
  }
})

test('receiving existing games and requesting an extra screen never issue open, close or navigate', async t => {
  const { authority, seal, open } = await import('../host/peer.mjs')
  const host = authority({metrics: () => ({name:'Phone',unbounded:true,sessions:20,freeMiB:0})})
  const {root,storage} = vault(t)
  const calls=[]
  const api = peers(root,storage,async (row,body)=>{
    if(body.op==='gameScreens'){calls.push(body);return {status:'waiting'}}
    const packet=seal(row,{at:Date.now(),body})
    const reply=open(row,await host.processPacket(packet),packet).value
    if(body.op==='info')reply.gameScreens=true
    return reply
  })
  const paired=await api('pair',host.issue(['192.168.1.2']).code)
  assert.equal(paired.gameScreens,true)
  assert.equal(paired.sessions,20)
  const base={host:host.id,device:paired.device,ticket:'f'.repeat(64)}
  await api('gameScreens',{...base,action:'list'})
  const reply=await api('gameScreens',{...base,action:'request',op:'open',url:'https://example.org'})
  assert.equal(reply.status,'waiting')
  assert.deepEqual(calls.map(b=>[b.op,b.action]),[['gameScreens','list'],['gameScreens','request']])
  assert.equal(calls[1].ticket,base.ticket)
  assert.ok(!('url' in calls[1]))
  await assert.rejects(api('gameScreens',{...base,action:'close'}))
  await assert.rejects(api('gameScreens',{...base,action:'tap',device:'wrong'}))
  assert.equal(calls.length,2)
})
