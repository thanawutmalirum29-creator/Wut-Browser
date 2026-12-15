import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {authority,seal,open,parseCode} from '../../Wut-Browser-host-p0/desktop/host/peer.mjs'
import {hostState} from '../../Wut-Browser-host-p0/desktop/host/state.mjs'
const directory=await mkdtemp(join(tmpdir(),'wut-qa-replay-'))
const revision=randomUUID(),calls=[]
try {
  let store=await hostState(directory)
  const pool={async execute(cmd){calls.push({op:cmd.op,metadataOnly:cmd.metadataOnly,suspend:cmd.suspend});return {seq:0}}}
  const create=async()=>authority({pool,metrics:()=>({name:'Owned QA',sessions:1,unbounded:true}),saved:await store.loadPeerAuthority(revision),checkpoint:s=>store.savePeerAuthority(revision,s)})
  const first=await create(),ticket=parseCode(first.issue(['192.168.1.8']).code)
  const pair=seal(ticket,{at:Date.now(),body:{op:'pair'}})
  const grant={...ticket,token:open(ticket,await first.processPacket(pair),pair).value.grant}
  const packet=seal(grant,{at:Date.now(),body:{op:'frame',host:first.id,id:randomUUID(),token:randomBytes(32).toString('hex'),metadataOnly:true,suspend:true}})
  const accepted=open(grant,await first.processPacket(packet),packet)
  await first.clear({forget:false});store=await hostState(directory)
  const second=await create(),replayed=open(grant,await second.processPacket(packet),packet)
  const receipt={sourceCommit:'27535ca5d1afe113319ba8272d876320495cef96',scope:'Actual peer authority/AES reconstruction and protocol dispatch; browser pool is a recording stub. No native capture claim.',firstAccepted:accepted.ok,replayAccepted:replayed.ok,calls,sameAuthority:first.id===second.id,files:{}}
  for(const name of ['peer.mjs','state.mjs','browser.mjs'])receipt.files[name]=createHash('sha256').update(await readFile(new URL('../../Wut-Browser-host-p0/desktop/host/'+name,import.meta.url))).digest('hex')
  await writeFile(new URL('./peer-frame-replay-fixed27535ca.json',import.meta.url),JSON.stringify(receipt,null,2)+'\n')
  console.log(JSON.stringify({firstAccepted:accepted.ok,replayAccepted:replayed.ok,dispatches:calls.length,sameAuthority:receipt.sameAuthority}))
  if(replayed.ok||calls.length!==1)process.exitCode=1
  await second.clear()
} finally {await rm(directory,{recursive:true,force:true})}
