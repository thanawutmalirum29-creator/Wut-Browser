// Create once, in a directory accessible only to the runtime owner. No PIN
// in command history, process arguments or logs. Approvals are added manually.
import { writeFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { pinVerifier } from '../devices.mjs'

const path = process.argv[2]
if (process.stdin.isTTY || !path || !isAbsolute(path)) throw new Error('Supply a PIN on stdin and an absolute devices file path')
let pin = ''
for await (const part of process.stdin) {
  pin += part
  if (pin.length > 8) throw new Error('Invalid PIN')
}
const verifier = await pinVerifier(pin.trim())
await writeFile(path, JSON.stringify({ verifier, approved: [] }) + '\n', { mode: 0o600, flag: 'wx' })
