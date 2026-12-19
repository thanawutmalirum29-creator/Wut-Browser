// Private, foreground WUT2 trial. The shell owns a new 0600 PNG on fd 3.
import { randomUUID } from 'node:crypto'
import { readFileSync, ftruncateSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { crc32, deflateSync } from 'node:zlib'
import qrcode from 'qrcode-generator'
import { chromium, firefox } from 'playwright-core'
import { startHost } from './index.mjs'
import { state } from '../supervisor/state.cjs'
import { call, parseCode, PeerRejection } from './peer.mjs'

// Local, grayscale PNG. No code, screenshot or grant is sent to a QR service.
function render(code) {
  const qr = qrcode(0, 'L')
  qr.addData(code, 'Byte')
  qr.make()
  const n = qr.getModuleCount() + 8
  const dark = (x, y) => x >= 4 && y >= 4 && x < n-4 && y < n-4 && qr.isDark(y-4,x-4)
  const int = value => { const b = Buffer.alloc(4); b.writeUInt32BE(value); return b }
  function chunk(name, data) {
    const bytes = Buffer.concat([Buffer.from(name), data])
    return Buffer.concat([int(data.length), bytes, int(crc32(bytes))])
  }
  const width = n*8
  const pixels = Buffer.alloc((width+1)*width)
  for (let y=0; y<width; y++) for (let x=0; x<width; x++) {
    pixels[y*(width+1)+x+1] = dark(x>>3, y>>3) ? 0 : 255
  }
  writeFileSync(3, Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR', Buffer.concat([int(width),int(width),Buffer.from([8,0,0,0,0])])),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))
  ]))
  if (process.stdout.columns >= n + 1) {
    for (let y=0; y<n; y+=2) {
      let line = ''
      for (let x=0; x<n; x++) line += ' ▀▄█'[Number(dark(x,y))+2*Number(dark(x,y+1))]
      console.log('\x1b[30;107m'+line+'\x1b[0m')
    }
  }
}

async function probe(code, relay) {
  // An unpaired ticket cannot read info. Only a verified, request-bound denial
  // proves the relay delivered both directions without consuming the invitation.
  const row = {...parseCode(code), addresses: []}
  for (let i=0; i<12; i++) {
    try { await call(row, {op:'info'}, relay) }
    catch (e) {
      if (e instanceof PeerRejection && e.code === 'denied') return
      await delay(1000)
      continue
    }
    throw Error('Unexpected grant')
  }
  throw Error('Relay offline')
}

if (!process.stdout.isTTY || !process.stderr.isTTY) throw Error('Private terminal required')
process.umask(0o077)
const root = mkdtempSync(join(tmpdir(),'wut-session-'))
const networkFile = new URL('../../app/src/main/assets/cloud/network.json', import.meta.url)
const { relay } = JSON.parse(readFileSync(networkFile))
const controller = new AbortController()
const store = state(root)
store.set(true)
const owner = {store, revision:store.intent()}
const engine = process.env.WUT_POD_BROWSER === 'firefox' ? firefox : chromium
process.env.WUT_CHROMIUM = engine.executablePath()
let stop, closing = false
function exit() {
  if (closing) return
  closing = true
  setTimeout(()=>process.exit(1), 10000).unref()
  finish().finally(()=>process.exit(0))
}
async function finish() {
  ftruncateSync(3,0)
  await stop?.()
  rmSync(root, {recursive:true,force:true})
}
for (const signal of ['SIGTERM','SIGINT','SIGHUP']) process.on(signal, exit)
let stage = engine.name() + ' / พอร์ตภายใน 49637'
try {
  stop = await startHost({directory:join(root,'machine'), networkFile, owner,
    report() {}, signal:controller.signal})
  stage = 'การสร้างคำเชิญ'
  store.write('invite-request',{nonce:randomUUID()})
  for (let i=0; i<50 && !store.read('invite'); i++) await delay(100)
  const {code,expires} = store.read('invite')
  stage = 'HTTPS/WSS ขาออกไปยัง Wut Relay'
  await probe(code,relay)
  stage = 'ไฟล์ QR'
  render(code)
  console.log('QR พร้อมใช้ครั้งเดียวถึง '+new Date(expires).toLocaleTimeString('en-GB',{timeZone:'Asia/Bangkok'})+' น. เวลาไทย')
  console.log('เปิด '+process.argv[2]+' ใน JupyterLab หรือคัดลอกรหัสด้านล่างลง https://wut-browser-web.pages.dev/')
  console.log(code)
  console.log('เก็บ Terminal นี้ไว้ กด Ctrl+C เพื่อหยุด Wut และลบเซสชันทดลอง')
  while (store.read('invite') && Date.now()<expires) await delay(500)
  ftruncateSync(3,0)
  if (Date.now()>=expires) {
    console.log('QR หมดอายุ รันคำสั่งเดิมเพื่อเริ่มใหม่')
    exit()
  } else console.log('จับคู่แล้ว · กด Ctrl+C เมื่อเลิกใช้')
} catch (e) {
  console.error('Wut เปิดไม่ได้ ตรวจ '+stage+' ('+(e.code || e.name)+')')
  await finish()
  process.exit(1)
}
