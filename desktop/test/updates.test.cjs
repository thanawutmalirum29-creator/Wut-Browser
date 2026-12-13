const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { sign, createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { newer, authenticate } = require('../updates.cjs')

test('require strict monotonic stable versions', () => {
  for (const value of ['0.1.7','0.1.6','1.2.3-alpha','v0.1.8','0.01.8']) assert(!newer(value, '0.1.7'))
  assert(newer('0.1.10', '0.1.9'))
})

test('bind update receipt to certificate, version, installer and exact signed bytes', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'wut-signature-test-'))
  try {
    execFileSync('openssl', ['req','-new','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=LocalTest',
      '-keyout','key','-outform','DER','-out','cert'], {cwd,stdio:'ignore'})
    const cert = readFileSync(join(cwd, 'cert'))
    const pin = createHash('sha256').update(cert).digest('hex')
    const data = Buffer.from(JSON.stringify({format:'wut-desktop-v1',version:'0.1.8',files:{'test.deb':pin}}))
    const envelope = {certificate:cert.toString('base64'),payload:data.toString('base64'),
      signature:sign('sha256',data,readFileSync(join(cwd,'key'))).toString('base64')}
    assert.equal(authenticate(envelope,'0.1.8','test.deb',pin),pin)
    assert.throws(() => authenticate(envelope,'0.1.8','test.deb'))
    assert.throws(() => authenticate(envelope,'0.1.9','test.deb',pin))
    assert.throws(() => authenticate(envelope,'0.1.8','test.exe',pin))
    envelope.payload = 'e30='
    assert.throws(() => authenticate(envelope,'0.1.8','test.deb',pin))
  } finally { rmSync(cwd,{recursive:true,force:true}) }
})
