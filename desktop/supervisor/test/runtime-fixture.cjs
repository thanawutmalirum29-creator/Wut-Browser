'use strict'
// Isolated IPC worker used only by the recovery tests. No network or credentials.
const fs = require('node:fs')
const path = require('node:path')
const directory = process.argv[2]
const file = name => path.join(directory, name)
fs.appendFileSync(file('starts'), process.pid + '\n')
process.on('disconnect', () => process.exit(0))
process.on('message', message => {
  if (message === 'stop') process.exit(0)
  const action = fs.readFileSync(file('mode'), 'utf8')
  if (action === 'crash') process.exit(1)
  if (action === 'hang') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
  process.send({ status: action })
})
