const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { sign, createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, existsSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { newer, authenticate, saveVerified } = require('../updates.cjs')
const { verify } = require('../scripts/verify-update.cjs')

test('require strict monotonic stable versions', () => {
  for (const value of ['0.1.9','0.1.8','0.1.7','0.1.6','1.2.3-alpha','v0.1.10','0.01.10']) assert(!newer(value, '0.1.9'))
  assert(newer('0.1.9', '0.1.8'))
  assert(newer('0.1.10', '0.1.9'))
})

test('bind update receipt to certificate, version, installer and exact signed bytes', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'wut-signature-test-'))
  try {
    execFileSync('openssl', ['req','-new','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=LocalTest',
      '-keyout','key','-outform','DER','-out','cert'], {cwd,stdio:'ignore'})
    const cert = readFileSync(join(cwd, 'cert'))
    const pin = createHash('sha256').update(cert).digest('hex')
    const data = Buffer.from(JSON.stringify({format:'wut-desktop-v1',version:'0.1.9',files:{'test.deb':pin}}))
    const envelope = {certificate:cert.toString('base64'),payload:data.toString('base64'),
      signature:sign('sha256',data,readFileSync(join(cwd,'key'))).toString('base64')}
    assert.equal(authenticate(envelope,'0.1.9','test.deb',pin),pin)
    assert.throws(() => authenticate(envelope,'0.1.9','test.deb'), /signature/)
    for (const version of ['0.1.8', '0.1.10']) {
      assert.throws(() => authenticate(envelope,version,'test.deb',pin), /manifest/)
    }
    assert.throws(() => authenticate(envelope,'0.1.9','test.exe',pin), /manifest/)
    envelope.payload = 'e30='
    assert.throws(() => authenticate(envelope,'0.1.9','test.deb',pin), /signature/)
  } finally { rmSync(cwd,{recursive:true,force:true}) }
})

test('never expose a partial, stale or altered update as a verified installer', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'wut-stream-test-'))
  t.after(() => rmSync(cwd, {recursive:true, force:true}))
  const path = join(cwd, 'verified.AppImage')
  const chunks = [Buffer.from('first'), Buffer.from('second')]
  const bytes = Buffer.concat(chunks)
  const hash = createHash('sha256').update(bytes).digest('hex')
  for (const bad of [[chunks[0]], [...chunks, chunks[0]], [...chunks].reverse()]) {
    await assert.rejects(saveVerified(bad, path, hash, bytes.length))
    assert(!existsSync(path) && !existsSync(path + '.part'))
  }
  async function *stream() {
    for (const chunk of chunks) { assert(!existsSync(path)); yield chunk }
  }
  assert.equal(await saveVerified(stream(), path, hash, bytes.length), path)
  await assert.rejects(saveVerified(chunks, path, hash, bytes.length), {code:'EEXIST'})
  assert.deepEqual(readFileSync(path), bytes)
  assert(!existsSync(path + '.part'))
})

test('Java receipt verifies in the shipped Node updater and production rejects the disposable key', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'wut-receipt-test-'))
  t.after(() => rmSync(cwd, {recursive:true, force:true}))
  const directory = join(cwd, 'distribution')
  mkdirSync(directory)
  const files = {'-setup.exe':'MZ', '-portable.exe':'MZ', '.AppImage':'\x7fELF', '.deb':'!<arch>\n'}
  for (const [suffix, magic] of Object.entries(files)) {
    const bytes = Buffer.alloc(1000000)
    bytes.write(magic)
    bytes.write(suffix, 128)
    writeFileSync(join(directory, 'wut-browser-0.2.1' + suffix), bytes)
  }
  const key = join(cwd, 'fixture.p12')
  const env = {...process.env, WUT_KEYSTORE_PATH:key, WUT_KEYSTORE_PASSWORD:'ephemeral',
    WUT_KEY_ALIAS:'test', WUT_KEY_PASSWORD:'ephemeral'}
  const run = (bin, args) => execFileSync(bin, args, {cwd, env, stdio:'pipe'})
  run('keytool', ['-genkeypair', '-alias', 'test', '-keyalg', 'RSA', '-keysize', '2048',
    '-dname', 'CN=WutFixture', '-validity', '1', '-keystore', key, '-storepass', 'ephemeral', '-storetype', 'PKCS12'])
  // Compile the actual release tool unchanged. The CLI always requires the
  // production signer. Only the fixture calls the format writer directly.
  writeFileSync(join(cwd, 'ReceiptTest.java'), `
    import java.security.*;
    class ReceiptTest {
      public static void main(String[] args) throws Exception {
        var password = "ephemeral".toCharArray();
        var store = KeyStore.getInstance(new java.io.File("fixture.p12"), password);
        SignDesktop.signInstallers((PrivateKey) store.getKey("test", password), store.getCertificate("test"));
      }
    }`)
  run('java', ['-m', 'jdk.compiler/com.sun.tools.javac.Main', '-d', cwd,
    join(__dirname, '../../scripts/SignDesktop.java'), 'ReceiptTest.java'])
  assert.throws(() => run('java', ['-cp', cwd, 'SignDesktop']), /Wrong release certificate/)
  assert(!existsSync(join(directory, 'desktop-update.json')))
  run('java', ['-cp', cwd, 'ReceiptTest'])
  const cert = run('keytool', ['-exportcert', '-alias', 'test', '-keystore', key, '-storepass', 'ephemeral'])
  const pin = createHash('sha256').update(cert).digest('hex')
  await assert.rejects(verify(directory), /signature/)
  assert.equal(Object.keys(await verify(directory, pin)).length, 4)
  writeFileSync(join(directory, 'wut-browser-0.2.1.deb'), 'different bytes')
  await assert.rejects(verify(directory, pin), /digest mismatch/)
})

test('channel selection separates upgrades from explicit earlier Stable requests and rejects inconsistent tags', () => {
  const { selectRelease } = require('../updates.cjs')
  const row = (tag_name, prerelease = false) => ({ tag_name, prerelease, draft:false })
  const rows = [row('v0.2.10-preview',true), row('v0.2.9-preview',true), row('v0.2.4'), row('v0.2.0'),
    row('v0.1.9'), row('v0.2.3-preview'), row('v0.2.12',true), row('v1.0.0/invalid'), {...row('v3.0.0'), draft:true}]
  assert.equal(selectRelease(rows,'0.2.1','previous').version,'0.2.0')
  assert.equal(selectRelease(rows,'0.2.1','stable').version,'0.2.4')
  assert.equal(selectRelease(rows,'0.2.1','preview').version,'0.2.10')
  assert.equal(selectRelease(rows,'0.2.4','stable'),undefined)
  assert.equal(selectRelease(rows,'0.1.9','previous'),undefined)
  assert.throws(() => selectRelease(rows,'0.2.1','other'))
})

test('only the pinned project receipt can offer an earlier installer and the offer is rechecked before downloading', async t => {
  const { checkUpdates, downloadUpdate } = require('../updates.cjs')
  const envelope = require('./fixtures/desktop-update-0.2.0.json')
  const name = 'wut-browser-0.2.0-setup.exe'
  const digest = 'sha256:' + authenticate(envelope,'0.2.0',name)
  const root = 'https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.2.0/'
  const asset = { name, digest, size:3000000, state:'uploaded', browser_download_url:root+name }
  const rows = [{ tag_name:'v0.2.0', draft:false, prerelease:false, assets:[asset] }]
  t.mock.method(globalThis,'fetch',async url => {
    if (url.endsWith('/releases?per_page=20')) return Response.json(rows)
    assert.equal(url,root+'desktop-update.json')
    return Response.json(envelope)
  })
  const options = { platform:'win32', arch:'x64', version:'0.2.1', channel:'previous' }
  const expected = await checkUpdates(options)
  assert.equal(expected.verified,true)
  assert.equal(expected.tag,'v0.2.0')
  asset.digest = 'sha256:' + '0'.repeat(64)
  assert.equal((await checkUpdates(options)).verified,false)
  await assert.rejects(downloadUpdate({ ...options, expected }), /No matching/)
})
