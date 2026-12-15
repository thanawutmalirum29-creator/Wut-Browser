'use strict'
// Negative controls for evidence classification, not simulated native passes.
const test=require('node:test')
const assert=require('node:assert/strict')
const {classifyBaseline}=require('./fullscreen-comparison.cjs')
const observed=()=>({status:'failed',platform:'win32',expectedCycles:20,completedCycles:0,
  source:{commit:'eefcbb041b2a285bc1145794867d6aa33c948ba8',tree:'26aef40623b7afb5bad8d280fa76d1f26ba35428'},
  native:{process:42},errors:[],failure:{message:'Native fullscreen did not exit through Escape'},
  failureState:{window:true,website:false,shell:{document:false}},
  cycles:[{cycle:1,tab:0,exit:'Escape',startedAt:100,entered:{window:true,website:false},focus:{id:7,view:true},
    input:{action:'key',key:'Escape',events:2,foreground:true,processId:42}}],
  captures:[{file:'failure.png',fixtureColorSamples:[100,0],sha256:'a'.repeat(64)}],
  trace:[{event:'native-key',wc:7,key:'Escape',type:'keyDown',at:101}]})

test('fullscreen baseline classification requires a delivered OS key and retained native failure',()=>{
  assert.deepEqual(classifyBaseline(observed(),1),{kind:'native-control-did-not-exit',key:'Escape',cycle:1})
  for(const alter of [r=>r.trace=[],r=>r.cycles[0].input.events=0,r=>r.cycles[0].input.foreground=false,
    r=>r.cycles[0].input.processId=43,r=>r.failureState.window=false,r=>r.captures=[],
    r=>r.cycles[0].entered.window=false,r=>r.failure.message='Chromium startup timed out']) {
    const record=observed();alter(record);assert.throws(()=>classifyBaseline(record,1))
  }
})

test('fullscreen baseline classification rejects source substitution success and cleanup failures',()=>{
  for(const alter of [r=>r.source.commit='other',r=>r.source.tree='other',r=>r.platform='linux',
    r=>r.status='passed',r=>r.cleanupFailure={message:'application remained alive'},
    r=>r.errors.push({kind:'pageerror',message:'fixture failed'})]) {
    const record=observed();alter(record);assert.throws(()=>classifyBaseline(record,1))
  }
  assert.throws(()=>classifyBaseline(observed(),0))
})

test('fullscreen baseline missing overlay requires preceding completed native cycles',()=>{
  const record=observed();record.failure.message='Expected exactly one visible native fullscreen exit overlay'
  record.cycles[0].exit='overlay';record.cycles[0].cycle=6;record.completedCycles=5
  assert.deepEqual(classifyBaseline(record,1),{kind:'native-overlay-missing',cycle:6})
  record.completedCycles=0;assert.throws(()=>classifyBaseline(record,1))
})
