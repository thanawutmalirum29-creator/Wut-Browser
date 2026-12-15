import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const source=readFileSync(new URL('../../app/src/main/assets/cloud/unified.js',import.meta.url),'utf8')
const controls=source.slice(source.indexOf('  let waiting, buffered = 0'),source.indexOf('  const action = (op, args) =>'))
const blurStart=source.indexOf("  window.addEventListener('blur',",source.indexOf('  function releaseKeys('))
const blur=source.slice(blurStart,source.indexOf("  window.addEventListener('pagehide', releaseKeys)",blurStart))
assert.ok(controls.includes('function control(')&&blur.includes('releaseKeys'),'actual receiver source boundaries')

// Actual control, keyboard and blur handlers with a deliberately deferred ACK.
// The DOM and transport are modeled; desktop-keyboard.test.mjs separately checks
// the same ordering against real receiver frames and native browser controls.
async function exercise(kind) {
  let resolveResponse,received,focused=true,pending
  const requested=new Promise(resolve=>{received=resolve})
  const response=new Promise(resolve=>{resolveResponse=resolve})
  const reopened=[],events=new Map()
  const keyboard={hardwareDefault:true,target:{kind:'text'},
    hardware:target=>{reopened.push(target.identity);keyboard.target=target},
    hide:()=>{keyboard.target=undefined}}
  const context=vm.createContext({closed:false,connected:true,state:'Online',inputPaused:false,docked:false,
    id:'owned-first',seq:0,inputDelay:0,encoder:new TextEncoder(),performance,
    window:{WutKeyboard:keyboard,addEventListener:(name,handler)=>events.set(name,handler)},
    document:{hasFocus:()=>focused},visible:()=>true,cancelIntent(){},
    smart:{interact(){},forced:()=>false},trackHolds(){},diagnostic(){},network:{interact(){}},advance(){},schedule(){},invalidate(){},
    acknowledge:seq=>{context.seq=seq},ordered:task=>Promise.resolve().then(()=>task(()=>true)),
    rpc:()=>{received();return response},
    releaseKeys:()=>{if(kind==='cleanup-ack-inactive')pending=vm.runInContext('control({op:"game",type:"key",key:"KeyA",down:false})',context)}})
  vm.runInContext('"use strict";\n'+controls+'\n'+blur,context)
  if(kind!=='cleanup-ack-inactive') {
    pending=vm.runInContext(kind==='current-activation'
      ?'control({op:"game",type:"down",x:0.5,y:0.5})'
      :'control({op:"insert",text:"owned A"})',context)
    await requested
  }
  if(kind!=='current-activation') {
    focused=false;keyboard.hide();events.get('blur')()
    if(kind==='cleanup-ack-inactive')await requested
    if(kind==='old-ack-after-refocus')focused=true
  }
  resolveResponse({seq:1,results:[{ok:true,focus:'text',caret:{length:7,start:7,end:7}}]})
  await pending
  return reopened
}

test('Desktop delayed input ACK cannot reclaim the old visible receiver after focus leaves',async()=>{
  assert.deepEqual(await exercise('old-ack-inactive'),[])
})

test('Desktop blur retires the old input ACK even if that receiver later regains focus',async()=>{
  assert.deepEqual(await exercise('old-ack-after-refocus'),[])
})

test('Desktop blur cleanup ACK cannot create an input proxy in an unfocused receiver',async()=>{
  assert.deepEqual(await exercise('cleanup-ack-inactive'),[])
})

test('Desktop current focused field activation still creates its hardware input target',async()=>{
  assert.deepEqual(await exercise('current-activation'),['owned-first:1'])
})
