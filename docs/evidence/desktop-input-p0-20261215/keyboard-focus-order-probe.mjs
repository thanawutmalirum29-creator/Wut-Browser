import {readFile,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import vm from 'node:vm'
const cwd='/workspace/scratch/a3dade00c754/Wut-Browser-web-keyboard'
const ref=process.argv[2]||'e90664de5bc3521405e1a6c09aacf24ad475c284'
const source=ref==='working'?await readFile(cwd+'/app/src/main/assets/cloud/unified.js','utf8'):
  execFileSync('git',['show',ref+':app/src/main/assets/cloud/unified.js'],{cwd,encoding:'utf8'})
const code=source.slice(source.indexOf('  let waiting, buffered = 0'),source.indexOf('  const action = (op, args) =>'))
const blurStart=source.indexOf("  window.addEventListener('blur',",source.indexOf('  function releaseKeys('))
const blur=source.slice(blurStart,source.indexOf("  window.addEventListener('pagehide', releaseKeys)",blurStart))
if(!code.includes('function control(')||!blur.includes('releaseKeys'))throw Error('Missing actual source boundaries')
async function scenario(kind) {
  let release,ready,focused=true,pending
  const requested=new Promise(resolve=>{ready=resolve}),response=new Promise(resolve=>{release=resolve})
  const reopened=[],events=new Map()
  const keyboard={hardwareDefault:true,target:{kind:'text'},hardware:target=>{reopened.push(target.identity);keyboard.target=target},hide:()=>{keyboard.target=undefined}}
  const context=vm.createContext({closed:false,connected:true,state:'Online',inputPaused:false,docked:false,id:'owned-first',seq:0,inputDelay:0,
    encoder:new TextEncoder(),performance,window:{WutKeyboard:keyboard,addEventListener:(name,handler)=>events.set(name,handler)},
    document:{hasFocus:()=>focused},visible:()=>true,cancelIntent(){},smart:{interact(){},forced:()=>false},
    trackHolds(){},diagnostic(){},network:{interact(){}},advance(){},schedule(){},invalidate(){},
    acknowledge:seq=>{context.seq=seq},ordered:task=>Promise.resolve().then(()=>task(()=>true)),rpc:()=>{ready();return response},
    releaseKeys:()=>{if(kind==='cleanup-ack-inactive')pending=vm.runInContext('control({op:"game",type:"key",key:"KeyA",down:false})',context)}})
  vm.runInContext('"use strict";\n'+code+'\n'+blur,context)
  if(kind!=='cleanup-ack-inactive') {
    pending=vm.runInContext('control({op:"insert",text:"owned A"})',context)
    await requested
  }
  focused=false;keyboard.hide();events.get('blur')()
  if(kind==='cleanup-ack-inactive')await requested
  if(kind==='old-ack-after-refocus')focused=true
  release({seq:1,results:[{ok:true,focus:'text',caret:{length:7,start:7,end:7}}]})
  await pending
  return {kind,oldPaneVisible:true,oldPaneHasFocus:focused,reopened,passed:reopened.length===0}
}
const cases=[]
for(const kind of ['old-ack-inactive','old-ack-after-refocus','cleanup-ack-inactive'])cases.push(await scenario(kind))
const report={schema:1,source:ref,unifiedSha256:createHash('sha256').update(source).digest('hex'),
  scope:'Actual shipped control/keyboard and blur handler with deferred RPC and explicit focus model; no native browser claim',cases,passed:cases.every(row=>row.passed)}
await writeFile(new URL('keyboard-focus-order-'+(ref==='working'?'working':'original')+'.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report))
if(!report.passed)process.exitCode=1
