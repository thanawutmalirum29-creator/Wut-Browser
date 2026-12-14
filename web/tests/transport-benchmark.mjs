// Opt-in owned-loopback measurement. This does not run a production Host.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright'
import { loopbackPacer } from './support/loopback-pacer.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const now = () => performance.timeOrigin + performance.now()
const options = { rates:[4,8,16,32,64,128,256,512,1000], screens:[1,2,4,6,8], seconds:30,
  height:null, interval:null, sceneMs:5000, output:resolve(root, 'web/test-results/transport-benchmark') }
for (let i=2; i<process.argv.length; i++) {
  const [flag, inline] = process.argv[i].split('=')
  assert.ok(['--rates','--screens','--seconds','--height','--interval','--scene-ms','--output'].includes(flag),
    'Unknown argument: '+flag)
  const value = inline ?? process.argv[++i]
  assert.ok(value, 'Missing value for '+flag)
  const name = flag==='--scene-ms' ? 'sceneMs' : flag.slice(2)
  options[name] = ['rates','screens'].includes(name) ? value.split(',').map(Number)
    : name==='output' ? resolve(value) : Number(value)
}
assert.ok(options.rates.length && new Set(options.rates).size===options.rates.length &&
  options.rates.every(value => Number.isFinite(value) && value>=4 && value<=10000), 'Rates must be unique decimal kbps between 4 and 10000')
assert.ok(options.screens.length && new Set(options.screens).size===options.screens.length &&
  options.screens.every(value => [1,2,4,6,8].includes(value)), 'Choose screen counts from 1,2,4,6,8')
assert.ok(Number.isFinite(options.seconds) && options.seconds>=5 && options.seconds<=300, 'Seconds must be between 5 and 300')
assert.ok(options.height===null || [144,240,360,480,720].includes(options.height),
  'Choose a fixed Snapshot height of 144, 240, 360, 480 or 720')
assert.ok(options.interval===null || Number.isFinite(options.interval) && options.interval>=.1 && options.interval<=60,
  'Snapshot interval must be between 0.1 and 60 seconds')
assert.ok(Number.isInteger(options.sceneMs) && options.sceneMs>=100 && options.sceneMs<=5000,
  'Scene period must be an integer between 100 and 5000 milliseconds')
// Configure the real receiver preferences. Keep the webpage layout and the
// Host capability independent of the requested image dimensions.
const profile = {mode:options.height ? 'custom' : 'auto', stream:{
  delivery:options.interval ? 'interval' : 'adaptive', background:0,
  ...(options.interval ? {seconds:options.interval} : {}),
  ...(options.height ? {height:options.height} : {})
}}
const assets = ['unified.html','unified.css','unified.js','editor.js','direct-client.js',
  'direct-worker.js','smart-network.js','stream-budget.js','stream-controls.js','keyboard.js']
const paths = [...assets.map(name=>'app/src/main/assets/cloud/'+name),
  'app/src/main/assets/cloud/network.json','web/tests/transport-benchmark.mjs',
  'web/tests/support/loopback-pacer.mjs','web/package.json','web/package-lock.json',
  'docs/TRANSPORT_BENCHMARK.md']
const sourceHashes = async () => Object.fromEntries(await Promise.all(paths.map(async path=>
  [path,hash(await readFile(resolve(root,path)))])))
const sourceBefore = await sourceHashes()
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
const gitBefore={head:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),
  paths:Object.fromEntries(paths.map(path=>{
    try { return [path,hash(execFileSync('git',['show','HEAD:'+path],{cwd:root,stdio:['ignore','pipe','pipe']}))===sourceBefore[path]
      ? 'matches HEAD' : 'working tree differs from HEAD'] }
    catch { return [path,'uncommitted new file; exact working bytes are SHA-pinned in sourceBefore'] }
  }))}
const bytes = new Map(await Promise.all(assets.map(async name =>
  [name,await readFile(resolve(root,'app/src/main/assets/cloud',name))])))
// Claim a new directory, even when a previous run left only raw case files.
await mkdir(dirname(options.output),{recursive:true})
await mkdir(options.output)
await writeFile(resolve(options.output,'report.json'), '{}\n',{flag:'wx'})
async function save(name, value) {
  const path = resolve(options.output,name)
  await writeFile(path+'.partial',JSON.stringify(value,null,2)+'\n')
  await rename(path+'.partial',path)
}
const report = { schema:1, status:'running', started:new Date().toISOString(), node:process.version,
  options, sourceBefore, gitBefore, cases:[],
  scope:{ transport:'Plain HTTP over owned 127.0.0.1 TCP connections',
    rate:'aggregateTcpKbps is one shared bidirectional TCP-payload budget across all sockets',
    receiver:'Unmodified shipped receiver in same-origin child iframes sharing its real parent scheduler',
    fixture:'Preencoded deterministic JPEG boards; no production Host capture or CPU measurement',
    excluded:['IP/TCP headers','ACK packets','retransmissions','TLS','packet loss','physical or mobile networks',
      'public relays','production launcher UI','production Host scheduling and capture cost'],
    bootstrap:'Unpaced warmup is excluded. Fixed-window, drain and abort observations remain separate.',
    interception:'An allow-only origin guard continues owned requests unchanged and aborts external requests. Its driver overhead is included; no measured request is fulfilled or redirected.' } }

// Every reported image is generated before any measured connection is opened.
async function encodeBoards(browser) {
  const page = await browser.newPage()
  try {
    const started = now()
    const result = await page.evaluate(({maxScreens,heights}) => {
      const base = document.createElement('canvas'); base.width=1280; base.height=720
      const context = base.getContext('2d'), output=[]
      const scaled = document.createElement('canvas'), small=scaled.getContext('2d')
      for (let pane=0; pane<maxScreens; pane++) for (let scene=0; scene<4; scene++) {
        context.fillStyle='#171b29'; context.fillRect(0,0,1280,720)
        for (let cell=0; cell<4; cell++) {
          context.fillStyle=cell===scene?'#26a269':'#3151bd'
          context.fillRect(10+cell*320,10,300,125)
        }
        context.fillStyle='#f3f4f6'; context.font='32px sans-serif'
        context.fillText('Owned board '+(pane+1)+' · state '+scene,25,185)
        for (let row=0; row<7; row++) for (let column=0; column<4; column++) {
          const x=25+column*315, y=215+row*67
          context.fillStyle=(row+column+pane)%2?'#263447':'#374357'
          context.fillRect(x,y,295,55)
          context.fillStyle='#e5e7eb'; context.font='20px sans-serif'
          context.fillText('Room '+(row*4+column+1)+' · '+((pane+scene+row)%9),x+12,y+35)
        }
        for (const height of heights) {
          scaled.height=height; scaled.width=Math.round(height*16/9)
          small.drawImage(base,0,0,scaled.width,height)
          for (const jpeg of [30,38,42,50,60,67,82]) output.push({pane,scene,height,jpeg,
            width:scaled.width,data:scaled.toDataURL('image/jpeg',jpeg/100).split(',')[1]})
        }
      }
      return output
    },{maxScreens:Math.max(...options.screens),heights:options.height ? [64,options.height] : [64,96,120,144,240,360,720]})
    const boards = new Map(result.map(image => {
      const raw=Buffer.from(image.data,'base64')
      return [[image.pane,image.scene,image.height,image.jpeg].join(':'),{...image,hash:hash(raw),jpegBytes:raw.length}]
    }))
    report.encoder={ count:boards.size, elapsedMs:now()-started,
      imageSetSha256:hash(JSON.stringify([...boards].map(([key,image])=>[key,image.hash]))),
      scenes:4, scenePeriodMs:options.sceneMs, source:'Native Chromium canvas JPEG encoder before warmup',
      pixelOracle:'Four top cells; exactly one green-dominant center identifies the decoded board state' }
    return boards
  } finally { await page.close() }
}

// Read-only browser observers see only the test key, counters and owned pixels.
function observeReceiver() {
  const clock=()=>performance.timeOrigin+performance.now()
  const observation=window.__transportObservation={paints:[],inputs:[],output:[],faults:[]}
  window.__transportDocument=document
  let painted=0, outputStamp=''
  new MutationObserver(() => {
    const canvas=document.getElementById('snapshot'), value=Number(canvas?.dataset.frame)||0
    if (value>painted) {
      painted=value
      try {
        const context=canvas.getContext('2d'), pixels=[]
        for (let cell=0; cell<4; cell++) pixels.push([...context.getImageData(
          Math.floor(canvas.width*(.125+.25*cell)),Math.floor(canvas.height*.1),1,1).data])
        const green=pixels.flatMap((pixel,index)=>pixel[1]>pixel[2]+30 ? [index] : [])
        observation.paints.push({at:clock(),counter:value,width:canvas.width,height:canvas.height,
          scene:green.length===1?green[0]:null,pixels})
      } catch (error) { observation.faults.push({at:clock(),error:error.name}) }
    }
    const output=document.querySelector('output')
    if (output && output.textContent!==outputStamp) {
      outputStamp=output.textContent
      const ack=/Input ACK (\d+) ms/.exec(outputStamp)
      observation.output.push({at:clock(),inputAckMs:ack?Number(ack[1]):null,
        inbound:Number(output.dataset.inbound)||0,outbound:Number(output.dataset.outbound)||0,
        state:document.getElementById('status')?.textContent||null})
    }
  }).observe(document,{subtree:true,attributes:true,childList:true,characterData:true})
  for (const type of ['keydown','keyup']) window.addEventListener(type,event => {
    if (event.code==='ArrowRight' && event.target===document.querySelector('main'))
      observation.inputs.push({at:clock(),type,trusted:event.isTrusted,repeat:event.repeat})
  },true)
}

function checkAccounting(snapshot) {
  for (const direction of ['up','down']) {
    assert.equal(snapshot.read[direction],snapshot.submitted[direction]+
      snapshot.queuedByDirection[direction]+snapshot.discardedQueuedBytes[direction])
    assert.equal(snapshot.submitted[direction],snapshot.callbackCompleted[direction]+
      snapshot.erroredWriteBytes[direction]+snapshot.pendingWriteBytes[direction])
  }
  return snapshot
}

async function measure(browser,boards,aggregateTcpKbps,screens) {
  let context,page,server,pacer,phase='bootstrap',windowStart,windowEnd
  const started=now(), sessions=Array.from({length:screens},(_,pane)=>({pane,id:randomUUID(),
    token:'a'.repeat(64),seq:0,commands:new Map(),effects:0,opens:0,closed:false}))
  const byId=new Map(sessions.map(session=>[session.id,session]))
  const host='d'.repeat(64), website='https://owned-board.example.test/'
  const originCalls=[], browserCalls=[], requests=new Map(), activeRequests=new Set(), observers=new Set()
  const serverErrors=[], pageErrors=[], forbiddenRequests=[], blockedRequests=[]
  const gestures=sessions.map(session=>({pane:session.pane,key:'ArrowRight',status:'planned',
    plannedOffsetMs:Math.min(2000,options.seconds*200)+session.pane*350}))
  const result={schema:1,status:'running',aggregateTcpKbps,screens,requestedSeconds:options.seconds,
    profile,scenePeriodMs:options.sceneMs,
    started:new Date().toISOString(), sourceBefore, gitBefore, gestures,originCalls,browserCalls,
    serverErrors,pageErrors,forbiddenRequests,blockedRequests}
  let clockOffset=0
  const phaseAt=()=>phase
  async function listen() {
    server=createServer((request,response)=>void (async()=>{
      const path=new URL(request.url,'http://127.0.0.1').pathname.slice(1)
      const reply=(body,type='application/json',status=200)=>{
        response.writeHead(status,{'content-type':type,'cache-control':'no-store','content-length':Buffer.byteLength(body)})
        response.end(body)
      }
      if (!path) return reply('<!doctype html><meta charset="utf-8"><title>Owned receiver transport fixture</title>'+
        '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}#panes{height:100%;display:grid;gap:2px}iframe{width:100%;height:100%;border:0;min-width:0;min-height:0}</style><main id="panes"></main>','text/html')
      if (path==='favicon.ico') return reply('','text/plain',204)
      if (path==='network.json') return reply(JSON.stringify({sameOrigin:true}))
      if (bytes.has(path)) return reply(bytes.get(path),path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html')
      if (path==='v1/hosts') {
        const body=JSON.stringify({recommended:host,
          hosts:[{id:host,name:'Owned byte-paced fixture',status:'Online',unbounded:true,sessions:screens,rtc:false}]})
        const call={serial:originCalls.length+1,pane:null,op:'hosts',phase:phaseAt(),receivedAt:now(),
          requestJsonBytes:0,responseJsonBytes:Buffer.byteLength(body),responseCreatedAt:now()}
        originCalls.push(call)
        response.on('finish',()=>{call.originWriteFinishedAt=now()})
        response.on('close',()=>{call.originClosedAt=now();call.originWriteFinished=response.writableFinished})
        return reply(body)
      }
      assert.equal(path,'v1/session','Unexpected fixture route')
      assert.equal(request.method,'POST')
      const chunks=[]; let length=0
      for await (const chunk of request) { length+=chunk.length; assert.ok(length<=100000); chunks.push(chunk) }
      const task=JSON.parse(Buffer.concat(chunks).toString()), session=byId.get(task.id)
      assert.ok(session && task.host===host && task.token===session.token,'Unknown synthetic session')
      const call={serial:originCalls.length+1,pane:session.pane,op:task.op,phase:phaseAt(),receivedAt:now(),
        requestJsonBytes:length,seq:task.seq??null,metadataOnly:task.metadataOnly===true,probe:task.probe===true,
        capture:task.capture??null,hadKnown:typeof task.known==='string'}
      originCalls.push(call)
      if (task.op==='open') session.opens++
      if (task.op==='close') session.closed=true
      assert.ok(['open','frame','control','quality','close'].includes(task.op),'Unexpected receiver operation')
      let controls
      if (task.op==='control') {
        assert.ok(Number.isSafeInteger(task.seq) && task.seq>0)
        assert.ok(Array.isArray(task.commands) && task.commands.length>0)
        for (const command of task.commands) assert.deepEqual(Object.keys(command).sort(),['down','key','op','type'])
        assert.ok(task.commands.every(command=>command.op==='game' && command.type==='key' &&
          command.key==='ArrowRight' && typeof command.down==='boolean'),'Only the owned test key is allowed')
        const digest=hash(JSON.stringify(task.commands)), previous=session.commands.get(task.seq)
        if (previous) { assert.equal(previous.digest,digest,'A retried sequence cannot change input'); call.duplicate=true }
        else {
          assert.equal(task.seq,session.seq+1,'Control sequence must be contiguous')
          session.seq=task.seq
          controls={digest,down:task.commands.filter(command=>command.down).length,
            up:task.commands.filter(command=>!command.down).length}
          session.commands.set(task.seq,controls)
          session.effects+=controls.down
          call.duplicate=false
        }
        call.commands={down:task.commands.filter(command=>command.down).length,up:task.commands.filter(command=>!command.down).length}
        controls={seq:task.seq,results:task.commands.map(()=>({ok:true}))}
      }
      const answer={seq:session.seq,title:'Owned board '+(session.pane+1),url:website,
        snapshotV2:true,maxSnapshot:720,autoFit:false,touchScroll:false,...controls}
      if (task.op==='frame' && !task.metadataOnly) {
        const scene=windowStart ? Math.floor(Math.max(0,now()-windowStart)/options.sceneMs)%4 : 0
        const height=task.probe?64:task.capture?.height, jpeg=task.probe?30:task.capture?.jpeg
        if (options.height && !task.probe) {
          assert.equal(height,options.height,'The receiver must keep the fixed capture height')
          assert.equal(jpeg,67,'The fixed-height receiver must keep the requested JPEG quality')
        }
        const image=boards.get([session.pane,scene,height,jpeg].join(':'))
        assert.ok(image,'Unsupported fixture capture '+height+'/'+jpeg)
        answer.hash=image.hash
        if (!task.probe && task.known!==image.hash) answer.data=image.data
        call.image={scene,width:image.width,height:image.height,jpeg:image.jpeg,
          included:!!answer.data,jpegBytes:answer.data?image.jpegBytes:0}
      }
      const body=JSON.stringify(answer)
      call.responseJsonBytes=Buffer.byteLength(body); call.responseCreatedAt=now()
      response.on('finish',()=>{call.originWriteFinishedAt=now()})
      response.on('close',()=>{call.originClosedAt=now();call.originWriteFinished=response.writableFinished})
      reply(body)
    })().catch(error=>{
      serverErrors.push({phase:phaseAt(),at:now(),error:error.message})
      if (!response.headersSent) response.writeHead(500,{'content-type':'text/plain','cache-control':'no-store'})
      response.end('Owned fixture failure')
    }))
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    pacer=await loopbackPacer({upstreamPort:server.address().port,kbps:0})
  }
  async function drain(maximumMs) {
    const deadline=now()+maximumMs
    let quietSince
    while (now()<deadline) {
      const snapshot=pacer.snapshot()
      if (!snapshot.queuedBytes && !snapshot.inFlight && !activeRequests.size) {
        quietSince??=now()
        if (now()-quietSince>=150) return true
      } else quietSince=undefined
      await sleep(20)
    }
    return false
  }
  const browserObservation=()=>page.evaluate(()=>[...document.querySelectorAll('iframe')].map(frame=>{
    const describe=doc=>doc?{protocol:new URL(doc.URL).protocol,path:new URL(doc.URL).pathname,
      readyState:doc.readyState,hasSnapshot:!!doc.getElementById('snapshot'),
      hasCurrentWindow:doc.defaultView===frame.contentWindow}:null
    return {
      pane:Number(frame.dataset.pane),sameDocument:frame.contentWindow.__transportDocument===frame.contentDocument,
      ...frame.contentWindow.__transportObservation,
      documents:{observed:describe(frame.contentWindow.__transportDocument),current:describe(frame.contentDocument)},
      info:{state:frame.contentWindow.wutTab?.info().status??null},
      canvas:{width:frame.contentDocument.getElementById('snapshot')?.width??0,
        height:frame.contentDocument.getElementById('snapshot')?.height??0,
        frameCounter:frame.contentDocument.getElementById('snapshot')?.getAttribute('data-frame')??null}
    }
  }))
  try {
    await listen()
    const origin='http://127.0.0.1:'+pacer.port
    context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1,serviceWorkers:'block'})
    const address=request=>{
      const url=new URL(request.url())
      return {protocol:url.protocol,origin:url.origin,path:url.pathname,method:request.method()}
    }
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url())
      if (url.origin===origin && ['http:','blob:'].includes(url.protocol)) return route.continue()
      blockedRequests.push({phase:phaseAt(),at:now(),...address(request)})
      return route.abort('blockedbyclient')
    })
    page=await context.newPage(); page.setDefaultTimeout(15000)
    page.on('pageerror',error=>pageErrors.push({phase:phaseAt(),at:now(),error:error.message}))
    context.on('request',request=>{
      if (request.url().startsWith('blob:'+origin+'/')) return // Owned in-memory decoder; no TCP request.
      if (!request.url().startsWith(origin+'/')) { forbiddenRequests.push({phase:phaseAt(),...address(request)}); return }
      activeRequests.add(request)
      if (!new URL(request.url()).pathname.startsWith('/v1/')) return
      const raw=request.postData(), task=raw?JSON.parse(raw):null
      const call={serial:browserCalls.length+1,pane:byId.get(task?.id)?.pane??null,op:task?.op??'hosts',
        phase:phaseAt(),requestedAt:now(),requestJsonBytes:raw?Buffer.byteLength(raw):0,
        seq:task?.seq??null,metadataOnly:task?.metadataOnly===true,probe:task?.probe===true,
        commandCount:task?.op==='control'?task.commands?.length??null:null}
      browserCalls.push(call); requests.set(request,call)
    })
    context.on('response',response=>{
      const call=requests.get(response.request())
      if (!call) return
      const observer=(async()=>{
        call.status=response.status(); call.headersAt=now()
        try {
          const body=await response.body()
          call.bodyReceivedAt=now();call.responseJsonBytes=body.length
          const value=JSON.parse(body.toString())
          if (call.op==='control') call.ack={seq:value.seq,results:value.results?.length??null,
            allAccepted:Array.isArray(value.results)&&value.results.every(result=>result.ok===true),
            valid:value.seq===call.seq && Array.isArray(value.results) && value.results.length===call.commandCount}
        } catch (error) { call.bodyError=error.name }
      })()
      observers.add(observer); void observer.finally(()=>observers.delete(observer))
    })
    context.on('requestfinished',request=>{ activeRequests.delete(request);const call=requests.get(request);if(call)call.finishedAt=now() })
    context.on('requestfailed',request=>{
      activeRequests.delete(request);const call=requests.get(request)
      if (call) {call.failedAt=now();call.failure=request.failure()?.errorText??'Unknown network failure'}
    })
    await page.addInitScript(observeReceiver)
    await page.goto(origin)
    await page.evaluate(({sessions,host,website,screens,profile})=>{
      localStorage.setItem('wut.stream.v1.config',JSON.stringify({auto:false,limit:0,share:'equal'}))
      const panes=document.getElementById('panes'), columns=screens===1?1:screens<=4?2:screens===6?3:4
      panes.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))'
      panes.style.gridTemplateRows='repeat('+Math.ceil(screens/columns)+',minmax(0,1fr))'
      for (const session of sessions) {
        sessionStorage.setItem('wut.network.tab.v1.'+session.id,JSON.stringify({token:session.token,host,requested:host,
          direct:false,opened:false,height:720,hostHeight:720,fps:1,snapshotRate:1,jpeg:67,...profile}))
        const frame=document.createElement('iframe'); frame.dataset.pane=session.pane
        frame.src='/unified.html#'+new URLSearchParams({id:session.id,host,url:website,lang:'en',toolbar:'pane'})
        panes.append(frame)
      }
    },{sessions:sessions.map(({pane,id,token})=>({pane,id,token})),host,website,screens,profile})
    await page.waitForFunction(count=>{
      const frames=[...document.querySelectorAll('iframe')]
      return frames.length===count && frames.every(frame=>{
        // Inspect the loaded Document before touching globals on an initial blank Window.
        const doc=frame.contentDocument
        return doc?.URL===frame.src && doc.readyState!=='loading' &&
          frame.contentWindow.wutTab?.info().status==='Online' &&
          Number(doc.getElementById('snapshot')?.dataset.frame)>0
      })
    },screens)
    await page.evaluate(rate=>{
      const frames=[...document.querySelectorAll('iframe')]
      for (const frame of frames) frame.contentWindow.wutTab.visible(false)
      const group=window.wutStreamGroup
      group.budget.configure({...group.budget.config,auto:false,limit:rate,share:'equal'})
      for (const client of group.clients.values()) client.changed()
    },aggregateTcpKbps)
    assert.ok(await drain(5000),'Unpaced bootstrap must drain before the measurement epoch')
    const baselineRequestedAt=now()
    const baseline=await browserObservation()
    result.warmupBaseline={schema:1,phase,excludedFromWindow:true,
      observationRequestedAt:baselineRequestedAt,observationReturnedAt:now(),
      aggregateTcpKbps,screens,sourceBefore,gitBefore,
      transport:pacer.snapshot(),rows:baseline,
      checks:baseline.map(row=>({pane:row.pane,sameDocument:row.sameDocument,
        hasObservedPaint:Array.isArray(row.paints)?row.paints.length>0:null,
        allScenesIdentified:Array.isArray(row.paints)?row.paints.every(paint=>paint.scene!==null):null,
        unidentifiedPaintIndices:Array.isArray(row.paints)?row.paints.flatMap((paint,index)=>paint.scene===null?[index]:[]):null,
        observerFaultCount:Array.isArray(row.faults)?row.faults.length:null}))}
    result.warmupBaselineFile=aggregateTcpKbps+'kbps-'+screens+'screens.warmup.json'
    await save(result.warmupBaselineFile,result.warmupBaseline)
    assert.ok(baseline.every(row=>row.sameDocument && row.paints.length>0 && row.paints.every(paint=>paint.scene!==null)))
    if (options.height) assert.ok(baseline.every(row=>row.paints.every(paint=>paint.height===options.height)),
      'Warmup must paint every pane at the requested fixed height')
    const beforeClock=now(), browserClock=await page.evaluate(()=>performance.timeOrigin+performance.now()), afterClock=now()
    clockOffset=browserClock-(beforeClock+afterClock)/2
    result.clock={browserMinusNodeMs:clockOffset,roundTripUncertaintyMs:(afterClock-beforeClock)/2}
    result.warmup={elapsedMs:now()-started,transport:checkAccounting(pacer.snapshot()),
      originRequests:originCalls.length,browserRequests:browserCalls.length,excluded:true}
    const cpu=process.cpuUsage(), memory=process.memoryUsage()
    pacer.start(aggregateTcpKbps)
    windowStart=now(); phase='measurement'
    const deadline=windowStart+options.seconds*1000
    await page.evaluate(()=>{for(const frame of document.querySelectorAll('iframe'))frame.contentWindow.wutTab.visible(true)})
    const input=(async()=>{
      for (const session of sessions) {
        const gesture=gestures[session.pane], target=windowStart+gesture.plannedOffsetMs
        await sleep(Math.max(0,target-now()))
        if (phase!=='measurement' || now()>=deadline) {
          Object.assign(gesture,{status:'not-dispatched',reason:'Measurement window ended before dispatch',finishedAt:now()})
          continue
        }
        Object.assign(gesture,{status:'dispatching',startedAt:now()})
        try {
          const frame=page.frames().find(frame=>new URL(frame.url()).hash.includes(session.id))
          assert.ok(frame,'Owned receiver frame must remain attached')
          await frame.locator('main').press('ArrowRight',{timeout:1500})
          Object.assign(gesture,{status:'dispatched',dispatchedAt:now()})
        } catch (error) { Object.assign(gesture,{status:'dispatch-failed',error:error.name,finishedAt:now()}) }
      }
    })()
    while (now()<deadline) await sleep(Math.max(1,Math.ceil(deadline-now())))
    windowEnd=now()
    const transport=checkAccounting(pacer.snapshot())
    const cpuAtBoundary=process.cpuUsage(cpu), memoryAtBoundary=process.memoryUsage()
    phase='drain'
    // Freeze mutable network rows before any DOM read or later socket completion.
    const windowOrigin=structuredClone(originCalls), windowBrowser=structuredClone(browserCalls)
    const pendingAtBoundary=browserCalls.filter(call=>call.requestedAt<=windowEnd && !call.bodyReceivedAt && !call.failedAt)
      .map(call=>({serial:call.serial,pane:call.pane,op:call.op,elapsedMs:windowEnd-call.requestedAt}))
    const observed=await browserObservation()
    const inWindow=value=>value!=null && value>=windowStart && value<=windowEnd
    const perPane=observed.map(row=>{
      const paints=row.paints.map(value=>({...value,at:value.at-clockOffset})).filter(value=>inWindow(value.at))
      const trusted=row.inputs.map(value=>({...value,at:value.at-clockOffset})).filter(value=>inWindow(value.at))
      assert.ok(trusted.every(event=>event.trusted && !event.repeat),'Every recorded input must be the trusted test gesture')
      assert.ok(paints.every(paint=>paint.scene!==null),'A painted JPEG must identify an owned board scene')
      if (options.height) assert.ok(paints.every(paint=>paint.height===options.height),
        'A painted JPEG must retain the requested fixed height')
      const ackBodies=windowBrowser.filter(call=>call.pane===row.pane && call.op==='control' && inWindow(call.bodyReceivedAt))
      const gesture=gestures.find(gesture=>gesture.pane===row.pane)
      return {pane:row.pane,sameDocument:row.sameDocument,observedStateAfterBoundary:row.info.state,
        paints,paintedFrames:paints.length,decodedCanvasFps:paints.length*1000/(windowEnd-windowStart),
        distinctScenes:[...new Set(paints.map(paint=>paint.scene))],trustedInputs:trusted,
        acknowledgements:ackBodies.map(call=>({seq:call.seq,ack:call.ack,
          requestToAckBodyMs:call.bodyReceivedAt-call.requestedAt,
          gestureToAckBodyMs:gesture?.startedAt!=null?call.bodyReceivedAt-gesture.startedAt:null})),
        displayedInputAck:row.output.map(value=>({...value,at:value.at-clockOffset}))
          .filter(value=>inWindow(value.at)&&value.inputAckMs!=null),observerFaults:row.faults}
    })
    const sum=(rows,key,predicate)=>rows.filter(predicate).reduce((total,row)=>total+(row[key]||0),0)
    result.window={startedAt:windowStart,endedAt:windowEnd,elapsedMs:windowEnd-windowStart,
      deadlineOvershootMs:windowEnd-deadline,domReadCompletedAt:now(),transport,perPane,pendingAtBoundary,
      gestures:structuredClone(gestures),
      apiRequests:{origin:windowOrigin.filter(call=>inWindow(call.receivedAt)),
        browser:windowBrowser.filter(call=>inWindow(call.requestedAt))},
      json:{browserRequestBodiesStarted:sum(windowBrowser,'requestJsonBytes',call=>inWindow(call.requestedAt)),
        originRequestBodiesReceived:sum(windowOrigin,'requestJsonBytes',call=>inWindow(call.receivedAt)),
        originResponseBodiesCreated:sum(windowOrigin,'responseJsonBytes',call=>inWindow(call.responseCreatedAt)),
        browserResponseBodiesReceived:sum(windowBrowser,'responseJsonBytes',call=>inWindow(call.bodyReceivedAt))},
      requestFailures:windowBrowser.filter(call=>inWindow(call.failedAt)),
      nodeHarness:{cpuMicroseconds:cpuAtBoundary,memoryBefore:memory,memoryAfter:memoryAtBoundary,
        scope:'This Node fixture and Playwright driver process only; not renderer, Host or whole-browser CPU/RAM'}}
    await page.evaluate(()=>{for(const frame of document.querySelectorAll('iframe'))frame.contentWindow.wutTab.visible(false)})
    await input
    const drained=await drain(2500)
    result.drain={completed:drained,maximumMs:2500,observedAt:now(),transport:checkAccounting(pacer.snapshot()),
      activeHttpRequests:activeRequests.size,excludedFromWindow:true}
    result.observerAfterDrain=await browserObservation()
    const missingGestures=gestures.flatMap(gesture=>{
      const observed=perPane[gesture.pane].trustedInputs
      const pair=observed.filter(event=>event.type==='keydown').length===1 &&
        observed.filter(event=>event.type==='keyup').length===1
      return gesture.status==='dispatched' && pair ? [] : [{pane:gesture.pane,status:gesture.status,
        reason:gesture.error??gesture.reason??'The complete trusted key pair was not observed inside the window'}]
    })
    result.workload={plannedGestures:screens,complete:missingGestures.length===0,missingGestures}
    for (const row of result.observerAfterDrain) {
      const session=sessions[row.pane]
      const down=row.inputs.filter(event=>event.type==='keydown').length
      const up=row.inputs.filter(event=>event.type==='keyup').length
      assert.ok(row.inputs.every(event=>event.trusted && !event.repeat),'Only actual trusted key events may produce effects')
      assert.deepEqual(row.faults,[],'A pixel observer error is a measurement fixture failure')
      assert.ok(session.effects<=down,'A control retry cannot produce more effects than trusted key downs')
      assert.ok([...session.commands.values()].reduce((sum,value)=>sum+value.up,0)<=up,
        'A control retry cannot produce more releases than trusted key ups')
    }
    assert.ok(browserCalls.filter(call=>call.op==='control'&&call.bodyReceivedAt)
      .every(call=>call.status===200 && call.ack?.valid && call.ack.allAccepted),'Every complete control ACK must match its actual sequence and command count')
    assert.ok(result.workload.complete,'The planned trusted workload must dispatch inside the window; failed/missing gestures are fixture failures, not network ACK results')
    assert.deepEqual(serverErrors,[],'The owned server must implement every observed fixture operation')
    assert.deepEqual(pageErrors,[],'Receiver page errors are not a bandwidth measurement')
    assert.deepEqual(forbiddenRequests,[],'Every browser request must remain on the owned loopback origin')
    assert.deepEqual(blockedRequests,[],'Unexpected egress attempts fail the fixture even when blocked')
    assert.ok(perPane.every(row=>row.sameDocument),'Measurement must retain each receiver Document')
    result.status='measured'
    result.delivery={panesWithPaint:perPane.filter(row=>row.paintedFrames>0).length,
      panesWithAck:perPane.filter(row=>row.acknowledgements.some(ack=>ack.ack?.allAccepted)).length,
      observedRequestFailures:result.window.requestFailures.length,
      note:'Counts and latency observations are results, not a minimum FPS or low-bandwidth pass assertion.'}
  } catch (error) {
    result.status=windowStart?'measurement-failed':'setup-failed'
    result.error={name:error.name,message:error.message,stack:error.stack}
  } finally {
    phase='abort'
    if (context) await context.close().catch(error=>{result.contextCloseError=error.name})
    if (pacer) { await pacer.stop(); result.abort={observedAt:now(),transport:checkAccounting(pacer.snapshot()),excludedFromWindow:true} }
    if (server) await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
    await Promise.allSettled([...observers])
    result.finished=new Date().toISOString()
    result.totalElapsedMs=now()-started
    result.sessionEffects=sessions.map(session=>({pane:session.pane,opens:session.opens,
      appliedDistinctSequences:session.commands.size,
      completeValidBrowserAckBodies:browserCalls.filter(call=>call.pane===session.pane&&call.op==='control'&&
        call.bodyReceivedAt&&call.ack?.valid&&call.ack.allAccepted).length,
      rightKeyDownEffects:session.effects,
      distinctKeyDownCommands:[...session.commands.values()].reduce((sum,value)=>sum+value.down,0),
      distinctKeyUpCommands:[...session.commands.values()].reduce((sum,value)=>sum+value.up,0)}))
    result.sourceAfter=await sourceHashes()
    result.gitAfter={head:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}')}
    result.sourceUnchanged=JSON.stringify(result.sourceAfter)===JSON.stringify(sourceBefore)
    if (!result.sourceUnchanged) result.status='source-changed'
    await save(aggregateTcpKbps+'kbps-'+screens+'screens.json',result)
  }
  return result
}

let browser
try {
  browser=await chromium.launch({executablePath:process.env.WUT_CHROMIUM,chromiumSandbox:true})
  report.browser={engine:'chromium',version:browser.version(),sandbox:true,
    executable:process.env.WUT_CHROMIUM??'Playwright pinned default'}
  const boards=await encodeBoards(browser)
  await save('report.json',report)
  for (const rate of options.rates) for (const screens of options.screens) {
    const measured=await measure(browser,boards,rate,screens)
    report.cases.push({aggregateTcpKbps:rate,screens,status:measured.status,
      file:rate+'kbps-'+screens+'screens.json',delivery:measured.delivery??null,error:measured.error??null})
    await save('report.json',report)
    console.log(JSON.stringify(report.cases.at(-1)))
    if (!measured.sourceUnchanged) throw Error('Benchmark or receiver source changed during measurement')
  }
  report.status=report.cases.every(row=>row.status==='measured')?'completed':'completed-with-fixture-failures'
  if (report.status!=='completed') process.exitCode=1
} catch (error) {
  report.status='failed';report.error={name:error.name,message:error.message,stack:error.stack};process.exitCode=1
} finally {
  if (browser) await browser.close()
  report.sourceAfter=await sourceHashes()
  report.gitAfter={head:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}')}
  report.sourceUnchanged=JSON.stringify(report.sourceAfter)===JSON.stringify(sourceBefore)
  if (!report.sourceUnchanged) {report.status='source-changed';process.exitCode=1}
  report.finished=new Date().toISOString()
  await save('report.json',report)
}
