'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const states = ['Listening', 'Online', 'Offline', 'Recovering', 'Restarting', 'Unreachable']

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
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
    return value?.enabled === true && typeof value.revision === 'string' && uuid.test(value.revision) ? value.revision : null
  }
  function set(enabled) {
    if (typeof enabled !== 'boolean') throw new TypeError('Host setting must be boolean')
    if (!!intent() !== enabled || (!enabled && read('intent')?.enabled !== false)) {
      write('intent', { enabled, revision: randomUUID() })
    }
  }
  // Runtime normally removes its own tabs. If it hung or crashed just as
  // consent was withdrawn, remove only its generated guest data here. The
  // machine identity, operator settings and Desktop profiles are separate.
  function forgetGuests() {
    const machine = path.join(directory, 'machine')
    if (!fs.lstatSync(machine, { throwIfNoEntry: false })?.isDirectory()) return
    for (const name of ['tabs.bin', 'tabs.bin.new', 'peers.bin', 'peers.bin.new']) {
      fs.rmSync(path.join(machine, name), { force: true })
    }
    const profiles = path.join(machine, 'profiles')
    if (fs.lstatSync(profiles, { throwIfNoEntry: false })?.isDirectory()) {
      for (const id of fs.readdirSync(profiles)) {
        if (uuid.test(id)) fs.rmSync(path.join(profiles, id), { recursive: true, force: true, maxRetries: 3 })
      }
    }
  }
  function status() {
    const revision = intent()
    if (!revision) return { enabled: false, status: 'Offline' }
    const value = read('health')
    if (value?.revision !== revision || !states.includes(value.status)) return { enabled: true, status: 'Recovering' }
    const age = Date.now() - value.at
    return { enabled: true, status: age >= 0 && age < 15000 ? value.status : 'Unreachable' }
  }
  return { directory, intent, set, status, read, write, forgetGuests }
}
module.exports = { states, state }
