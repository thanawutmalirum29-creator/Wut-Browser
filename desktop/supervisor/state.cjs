'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const states = ['Online', 'Offline', 'Recovering', 'Restarting', 'Unreachable']

function state(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  function read(name) {
    try { return JSON.parse(fs.readFileSync(path.join(directory, name + '.json'), 'utf8')) }
    catch { return null }
  }
  function write(name, data) {
    const target = path.join(directory, name + '.json')
    const tmp = target + '.' + randomUUID()
    fs.writeFileSync(tmp, JSON.stringify(data), { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(tmp, target)
  }
  function intent() {
    const value = read('intent')
    return value?.enabled === true && typeof value.revision === 'string' ? value.revision : null
  }
  function set(enabled) {
    if (typeof enabled !== 'boolean') throw new TypeError('Host setting must be boolean')
    if (!!intent() !== enabled) write('intent', { enabled, revision: randomUUID() })
  }
  function status() {
    const revision = intent()
    if (!revision) return { enabled: false, status: 'Offline' }
    const value = read('health')
    if (value?.revision !== revision || !states.includes(value.status)) return { enabled: true, status: 'Recovering' }
    const age = Date.now() - value.at
    return { enabled: true, status: age >= 0 && age < 15000 ? value.status : 'Unreachable' }
  }
  return { directory, intent, set, status, read, write }
}
module.exports = { states, state }
