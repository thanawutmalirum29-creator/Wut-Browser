import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const base = process.env.WUT_AGENT_ROOT
const version = (await readFile(resolve(base, 'active'), 'utf8')).trim()
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid release')
const path = name => pathToFileURL(resolve(base,version,'cloud',name)).href
const { runAgent } = await import(path('agent.mjs'))
const { privateJson } = await import(path('devices.mjs'))
const stop = new AbortController()
process.once('SIGINT', () => stop.abort())
process.once('SIGTERM', () => stop.abort())
await runAgent(privateJson(process.env.WUT_AGENT_FILE), stop.signal)
