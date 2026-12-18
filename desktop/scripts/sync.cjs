'use strict'
const fs = require('node:fs')
const path = require('node:path')
const desktop = path.resolve(__dirname, '..')
const root = path.resolve(desktop, '..')
const web = path.join(root, 'web/dist')
const network = path.join(root, 'app/src/main/assets/cloud/network.json')
if (!fs.existsSync(path.join(web, 'index.html'))) throw Error('Build web/dist with npm --prefix web run build first')
if (!fs.readFileSync(network).equals(fs.readFileSync(path.join(web, 'network/network.json')))) {
  throw Error('Web bundle and host must use the same gateway configuration')
}
const clock = path.join(desktop, 'clock')
fs.rmSync(clock, {recursive:true, force:true})
fs.cpSync(path.join(root, 'app/src/main/assets/clock'), clock, {recursive:true})
const ui = path.join(desktop, 'app-ui')
fs.rmSync(ui, { recursive: true, force: true })
fs.cpSync(web, ui, { recursive: true })
fs.copyFileSync(network, path.join(desktop, 'network.json'))
fs.mkdirSync(path.join(desktop, 'host/vendor'), {recursive: true})
fs.copyFileSync(path.join(root, 'app/src/main/assets/ad-domains.txt'), path.join(desktop, 'host/vendor/ad-domains.txt'))
fs.copyFileSync(path.join(root, 'cloud/public/protocol.mjs'), path.join(desktop, 'host/vendor/protocol.mjs'))
for (const module of ['control.mjs', 'runtime.mjs']) {
  fs.copyFileSync(path.join(root, 'cloud', module), path.join(desktop, 'host/vendor', module))
}
