'use strict'
const fs = require('node:fs')
const path = require('node:path')
let domains
function blockedAdHost(hostname) {
  if (!domains) {
    const bundled = path.join(__dirname, 'vendor/ad-domains.txt')
    const source = path.join(__dirname, '../../app/src/main/assets/ad-domains.txt')
    domains = new Set(fs.readFileSync(fs.existsSync(bundled) ? bundled : source, 'utf8')
      .split(/\r?\n/).filter(line => line && !line.startsWith('#')))
  }
  let host = hostname.toLowerCase().replace(/\.+$/, '')
  if (host.length > 253) return false
  while (host.includes('.')) {
    if (domains.has(host)) return true
    host = host.slice(host.indexOf('.') + 1)
  }
  return false
}
module.exports = {blockedAdHost}
