import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {mkdtemp, rm, mkdir, writeFile, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {sessions} from '../sessions.mjs'

test('a damaged native host registry cannot start Chromium or collect retained directories', async t => {
  const directory = await mkdtemp(join(tmpdir(),'wut-registry-'))
  t.after(() => rm(directory,{recursive:true,force:true}))
  const root = join(directory,'profiles',randomUUID())
  await mkdir(root,{recursive:true})
  await writeFile(join(root,'keep'),'owned')
  const row = {profileId:randomUUID(),session:'a'.repeat(64),seen:Date.now(),url:'https://owned.example/'}
  for (const other of [{session:'b'.repeat(64)}, {profileId:randomUUID()}, {profileId:'../other'}, {peerOwner:'unknown'}]) {
    const store = {load:async()=>[row,{...row,...other}]}
    await assert.rejects(sessions({directory,store}),/Invalid profile binding/)
    assert.equal(await readFile(join(root,'keep'),'utf8'),'owned')
  }
})
