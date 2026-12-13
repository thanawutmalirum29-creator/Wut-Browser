'use strict'
// Run without signing credentials. Use the shipped updater's production pin
// and re-read every installer from disk after Java has signed the manifest.
const fs = require('node:fs')
const {join} = require('node:path')
const {createHash} = require('node:crypto')
const {version} = require('../package.json')
const {authenticate} = require('../updates.cjs')

async function verify(directory, fingerprint) {
  const receipt = JSON.parse(await fs.promises.readFile(join(directory, 'desktop-update.json'), 'utf8'))
  const verified = {}
  for (const suffix of ['-setup.exe', '-portable.exe', '.AppImage', '.deb']) {
    const file = 'wut-browser-' + version + suffix
    const expected = authenticate(receipt, version, file, fingerprint)
    const path = join(directory, file)
    if (!(await fs.promises.lstat(path)).isFile()) throw Error('Invalid installer ' + file)
    const hash = createHash('sha256')
    for await (const chunk of fs.createReadStream(path)) hash.update(chunk)
    if (hash.digest('hex') !== expected) throw Error('Signed installer digest mismatch ' + file)
    verified[file] = expected
  }
  return verified
}
if (require.main === module) {
  verify(join(__dirname, '../../distribution')).then(result => console.log(JSON.stringify(result)))
    .catch(error => { console.error(error.message); process.exitCode = 1 })
}
module.exports = {verify}
