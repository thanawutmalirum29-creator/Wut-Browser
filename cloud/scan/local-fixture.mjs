// Only simulated camera frames and a local Workers runtime. Never connect to the named origin.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)('miniflare')
const qr = createRequire(new URL('../public/package.json',import.meta.url))('qrcode-generator')
export const origin = JSON.parse(await readFile(new URL('../../web/dist/network/network.json',import.meta.url),'utf8')).relay
assert.match(origin,/^https:\/\/wut-scan-qr\.[a-z0-9-]+\.workers\.dev$/)
export const root = new URL('../../web/dist/',import.meta.url)
const script = await readFile(new URL('./worker.mjs',import.meta.url),'utf8')
const pagesFunction = await readFile(new URL('../../web/functions/route/[id].js',import.meta.url),'utf8')

export function localRelay(t,id,outboundService=()=>{ throw Error('Unexpected external request') }) {
  const mf = new Miniflare(convertV4MiniflareOptions({modules:true, script, compatibilityDate:'2026-05-01',
    outboundService, durableObjects:{ ROOMS:{ className:'Room', useSQLite:true } }}))
  t.after(()=>mf.dispose())
  const path = origin+'/host/'+id
  const post = (body,site=origin)=>mf.dispatchFetch(origin+'/route/'+id,{
    method:'POST',headers:{'Content-Type':'application/octet-stream',Origin:site},body})
  const connect = (key,fields={})=>mf.dispatchFetch(path,{headers:{upgrade:'websocket',authorization:'Bearer '+key,...fields}})
  return {post,connect,mf}
}

// Run the actual Pages handler with its only upstream replaced by the local room.
export function localPages(t, mf, id) {
  const pages = new Miniflare(convertV4MiniflareOptions({
    modules:true, compatibilityDate:'2026-05-01',
    script: pagesFunction + '\nexport default { fetch(request) { return onRequest({request}) } }',
    async outboundService(request) {
      assert.equal(request.url,'https://wut-scan-qr.thanawutmalirum29.workers.dev/route/'+id)
      for (const name of ['origin','authorization','cookie','referer']) assert.equal(request.headers.get(name),null)
      assert.equal(request.headers.get('content-type'),'application/octet-stream')
      return mf.dispatchFetch(origin+'/route/'+id,{method:'POST',headers:request.headers,body:await request.arrayBuffer()})
    }
  }))
  t.after(()=>pages.dispose())
  return pages
}

function qrGrid(code) {
  const matrix = qr(0,'M')
  matrix.addData(code)
  matrix.make()
  const size = matrix.getModuleCount()
  return {size,pixels:Array.from({length:size*size},(_,i)=>matrix.isDark(Math.floor(i/size),i%size))}
}

function drawQR({size,pixels,camera}) {
  function draw() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = (size+8)*6
    const g = canvas.getContext('2d')
    g.fillStyle = 'white'
    g.fillRect(0,0,canvas.width,canvas.height)
    g.fillStyle = 'black'
    pixels.forEach((p,i)=>{if(p)g.fillRect((i%size+4)*6,(Math.floor(i/size)+4)*6,6,6)})
    return canvas
  }
  if (!camera) return draw().toDataURL().split(',')[1]
  navigator.mediaDevices.getUserMedia = async ()=>draw().captureStream(5)
}

export function cameraQR(page,code) {
  return page.addInitScript(drawQR,{...qrGrid(code),camera:true})
}

export async function fileQR(page,code) {
  const data = await page.evaluate(drawQR,qrGrid(code))
  await page.setInputFiles('#direct-image',{name:'owned.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})
}
