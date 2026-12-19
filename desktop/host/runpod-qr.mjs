// Private, foreground WUT2 trial. The shell owns a new 0600 PNG on fd 3.
import { randomUUID } from 'node:crypto'
import { readFileSync, ftruncateSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { invitationImage } from './runpod-pairing.mjs'
import { chromium, firefox } from 'playwright-core'
import { startHost } from './index.mjs'
import { hostState } from './state.mjs'
import { state } from '../supervisor/state.cjs'
import { call, parseCode, PeerRejection } from './peer.mjs'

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
  const machine = await hostState(join(root,'machine'))
  console.log('เลือกโฮสต์ Linux '+machine.id.slice(0,6)+' ใน Wut Browser')
  stage = 'การสร้างคำเชิญ'
  store.write('invite-request',{nonce:randomUUID()})
  for (let i=0; i<50 && !store.read('invite'); i++) await delay(100)
  const {code,expires} = store.read('invite')
  stage = 'HTTPS/WSS ขาออกไปยัง Wut Relay'
  await probe(code,relay)
  stage = 'ไฟล์ QR'
  const { png, lines } = invitationImage(code, process.stdout)
  writeFileSync(3, png)
  console.log('QR พร้อมใช้ครั้งเดียวถึง '+new Date(expires).toLocaleTimeString('en-GB',{timeZone:'Asia/Bangkok'})+' น. เวลาไทย')
  console.log('ใน JupyterLab เปิดไฟล์ '+process.argv[2]+' เพื่อดู QR เต็มรูป')
  console.log('บน iPad เครื่องเดียวกัน วางรหัสนี้ใน https://wut-browser-web.pages.dev/')
  console.log(code)
  console.log('เปิด Terminal นี้ไว้ ระหว่างใช้งาน Wut')
  if (lines.length) console.log(lines.join('\n'))
  while (store.read('invite') && Date.now()<expires) await delay(500)
  ftruncateSync(3,0)
  if (Date.now()>=expires) {
    console.log('QR หมดอายุ รันคำสั่งเดิมเพื่อเริ่มใหม่')
    exit()
  } else console.log('จับคู่แล้ว · หากต้องการหยุด Wut ให้เปิด Terminal ใหม่แล้วใช้ bash /opt/wut-runpod/manage.sh stop')
} catch (e) {
  console.error('Wut เปิดไม่ได้ ตรวจ '+stage+' ('+(e.code || e.name)+')')
  await finish()
  process.exit(1)
}
