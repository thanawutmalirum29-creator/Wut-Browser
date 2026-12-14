import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gameInput } from '/workspace/scratch/7b31a3e72acd/Wut-Browser-legacy-input-lease/cloud/host.mjs'

const sourcePath='/workspace/scratch/7b31a3e72acd/Wut-Browser-legacy-input-lease/cloud/host.mjs'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const sourceBefore=hash(await readFile(sourcePath))
assert.equal(sourceBefore,'5791115fa1211c5eb497a09780343fc718cef9b268d29a8531a4c8d5e0007fd5')
const events=[]
let nativeHeld=false, upAttempts=0
const input=gameInput({
  viewportSize:()=>({width:640,height:360}),
  keyboard:{
    down:async key=>{nativeHeld=true;events.push({type:'down',key})},
    up:async key=>{
      upAttempts++
      if(upAttempts===1){events.push({type:'up-rejected',key});throw Error('owned transient native failure')}
      nativeHeld=false;events.push({type:'up',key})
    }
  },
  mouse:{up:async()=>{}},
})
const down=await input.dispatch({id:1,type:'key',key:'Space',down:true})
const firstRelease=await input.release()
const lateExplicitUp=await input.dispatch({id:2,type:'key',key:'Space',down:false})
const closing=await input.close()
assert.equal(down,true);assert.equal(firstRelease,false)
assert.equal(lateExplicitUp,true);assert.equal(closing,true)
assert.equal(upAttempts,1);assert.equal(nativeHeld,true)
const report={schema:1,status:'reproduced',scope:'Actual gameInput module with an owned native-interface fake that rejects the first keyup before effect; no real browser failure or timing claim.',
  sourcePath,sourceBefore,sourceAfter:hash(await readFile(sourcePath)),
  results:{down,firstRelease,lateExplicitUp,closing,upAttempts,nativeHeld},events,
  finding:'Failed release clears tracked hold. A later explicit keyup and close are acknowledged without retrying the native keyup, leaving the simulated native hold active.',
  probeSha256:hash(await readFile(new URL(import.meta.url)))}
assert.equal(report.sourceBefore,report.sourceAfter)
await writeFile(new URL('./independent-release-failure.json',import.meta.url),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(report,null,2))
