import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { authority, open, seal, parseCode, peerGrant, call, PeerRejection } from '../peer.mjs'
import { relayServer } from '../../../cloud/public/relay.mjs'

const fixture = () => {
  const sessions = new Set()
  const host = authority({
    metrics: () => ({ name: 'Owned', unbounded: true, capacity: null, sessions: sessions.size, freeMiB: 0 }),
    pool: { async execute(cmd) { sessions.add(cmd.session); return { url: cmd.url, seq: 0 } } }
  })
  return { host, sessions }
}

test('only an authenticated request-bound peer reply produces a recovery rejection', async t => {
  const row = {protocol:'wut-peer-v2',scope:'tabs',id:'a'.repeat(64),token:'b'.repeat(64),addresses:[],relay:true}
  let mode = 'recovering'
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (_url, {body:packet}) => {
    if (mode==='transport') throw Error('recovering')
    if (mode==='http') return new Response('{"error":"recovering"}',{status:503})
    const bytes = seal(row,{ok:false,error:'recovering'},mode==='wrong-request' ? Buffer.from('another request') : packet)
    if (mode==='tampered') bytes[bytes.length-1] ^= 1
    return new Response(bytes,{headers:{'content-length':String(bytes.length)}})
  }
  const request = () => call(row,{op:'frame'},'https://relay.example.org')
  await assert.rejects(request(), error => error instanceof PeerRejection && error.code==='recovering')
  for (mode of ['transport','http','tampered','wrong-request']) {
    await assert.rejects(request(), error => !(error instanceof PeerRejection),mode)
  }
})

test('peer pairing consumes an invitation, rejects tampering, binds the device and allows 130 sessions', async () => {
  const { host, sessions } = fixture()
  const ticket = parseCode(host.issue(['192.168.1.9']).code)
  const packet = (row, body) => seal(row, { at: Date.now(), body })
  const request = packet(ticket, { op: 'pair' })
  const response = await host.processPacket(request)
  const grant = { ...ticket, token: open(ticket, response, request).value.grant }
  await assert.rejects(host.processPacket(request))
  assert.throws(() => open(ticket, response, packet(ticket, {op:'pair'})))
  const cmd = { op:'open', id:randomUUID(), token: randomBytes(32).toString('hex'), host:host.id, url:'https://game.example/' }
  const damaged = packet(grant, cmd)
  damaged[damaged.length - 1] ^= 1
  await assert.rejects(host.processPacket(damaged))
  for (let n = 0; n < 130; n++) {
    const p = packet(grant, { ...cmd, id:randomUUID() })
    assert.equal(open(grant, await host.processPacket(p), p).ok, true)
  }
  assert.equal(sessions.size, 130)
  const read = packet(grant, { op:'info' })
  assert.equal(open(grant, await host.processPacket(read), read).value.sessions, 130)
  assert.equal(open(grant, await host.processPacket(read), read).ok, false)
  host.clear()
  await assert.rejects(host.processPacket(packet(grant, {op:'info'})))
})

test('opaque relay routes only to the registered device and returns its authenticated response', async t => {
  const { host } = fixture()
  const server = relayServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = '127.0.0.1:' + server.address().port
  const url = 'http://' + origin + '/route/' + host.id
  const ws = new WebSocket('ws://' + origin + '/host/' + host.id, 'wut2.' + host.routeKey)
  t.after(() => { ws.close(); server.close() })
  ws.binaryType = 'arraybuffer'
  ws.onmessage = async ({data}) => {
    const packet = Buffer.from(data)
    ws.send(Buffer.concat([packet.subarray(0,16), await host.processPacket(packet.subarray(16))]))
  }
  await once(ws, 'open')
  const ticket = parseCode(host.issue([], true).code)
  const packet = seal(ticket, { at: Date.now(), body: { op:'pair' } })
  const wrong = await fetch(url.slice(0, -64) + 'a'.repeat(64), { method:'POST', body:packet })
  assert.equal(wrong.status, 503)
  const response = await fetch(url, { method:'POST', body:packet })
  assert.equal(response.status, 200)
  assert.equal(open(ticket, Buffer.from(await response.arrayBuffer()), packet).value.id, host.id)
})


test('Android and Desktop recover the same single-use WUT2 grant after a dropped reply', async () => {
  const { host } = fixture()
  const ticket = parseCode(host.issue(['192.168.1.8']).code)
  assert.equal(ticket.seededGrant, true)
  const seed = '01'.repeat(32)
  assert.equal(peerGrant('45'.repeat(32), 'ab'.repeat(32), seed),
    'ed40eee4ceaa5d2a290ed64905df3878e11e8843711c0f91275b04d86c595439')
  const pair = seed => seal(ticket, { at: Date.now(), body: { op:'pair', seed } })
  const bad = pair('short')
  assert.equal(open(ticket, await host.processPacket(bad), bad).ok, false)
  await host.processPacket(pair(seed))
  await assert.rejects(host.processPacket(pair(seed)))
  const row = { ...ticket, token:peerGrant(ticket.id, ticket.token, seed) }
  const info = row => seal(row, { at:Date.now(), body:{op:'info'} })
  const req = info(row)
  assert.equal(open(row, await host.processPacket(req), req).value.id, host.id)
  await assert.rejects(host.processPacket(info({...row, token:peerGrant(ticket.id,ticket.token,'00'.repeat(32))})))
  host.clear()
  await assert.rejects(host.processPacket(info(row)))
})

test('browser relay requires exact owner-approved sites and host IDs', async t => {
  const {host} = fixture()
  const site = 'https://player.example.org'
  assert.throws(()=>relayServer({origins:[site]}))
  for (const origin of ['*','http://player.example.org',site+'/path',site+'/']) {
    assert.throws(()=>relayServer({origins:[origin],allowedHosts:[host.id]}))
  }
  const server = relayServer({origins:[site],allowedHosts:[host.id]}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port+'/route/'
  const check=(origin,id=host.id)=>fetch(url+id,{method:'OPTIONS',headers:{origin,'Access-Control-Request-Method':'POST'}})
  const ok=await check(site)
  assert.equal(ok.status,204)
  assert.equal(ok.headers.get('access-control-allow-origin'),site)
  assert.equal((await check(site+'.example.org')).status,403)
  assert.equal((await check(site,'a'.repeat(64))).status,403)
  assert.equal((await fetch(url+host.id,{method:'POST',headers:{origin:site},body:'no'})).status,415)
})

test('a different configured relay never receives a WUT2 packet', async t => {
  const {host} = fixture()
  const ticket = parseCode(host.issue([], true, 'a'.repeat(64)).code)
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch=original })
  let sent = false
  globalThis.fetch = async () => { sent = true; throw Error('unexpected') }
  await assert.rejects(call(ticket,{op:'pair'},'https://different.example.org'))
  assert.equal(sent,false)
})
