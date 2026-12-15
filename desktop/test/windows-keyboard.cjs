'use strict'
// OS-synthesized input to the actual foreground Electron window. This is not
// physical keyboard or installed-IME acceptance; those remain separate.
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {createHash}=require('node:crypto')
const execute=promisify(execFile)
const root=path.resolve(__dirname,'../..')
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')

async function until(check,message) {
  const end=Date.now()+10000
  do {const result=await check();if(result)return result;await new Promise(resolve=>setTimeout(resolve,40))}while(Date.now()<end)
  throw Error(message)
}

async function exercise({app,page,read,activate,identities,selector,output,kind}) {
  assert.equal(process.platform,'win32','Native keyboard acceptance requires Windows')
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.mkdir(output)
  const report={schema:1,status:'running',kind,input:'Windows SendInput Unicode and virtual keys to the owned foreground Electron window',
    actions:[],captures:[],pendingAcceptance:['Physical keyboard and installed Windows IME remain untested']}
  const save=()=>fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n')
  let failure
  try {
    report.source={commit:(await execute('git',['rev-parse','HEAD'],{cwd:root})).stdout.trim(),inputs:{}}
    for(const file of ['desktop/test/windows-keyboard.cjs','desktop/test/windows-native-input.ps1',
      'desktop/local-preload.cjs','app/src/main/assets/cloud/keyboard.js','app/src/main/assets/cloud/unified.js']) {
      report.source.inputs[file]=digest(await fs.readFile(path.join(root,file)))
    }
    report.native=await app.evaluate(({BrowserWindow})=>{
      const window=BrowserWindow.getAllWindows().find(row=>row.webContents.getURL()==='wut://app/')
      if(!window)throw Error('Owned Wut window missing')
      window.focus()
      return{process:process.pid,handle:window.getNativeWindowHandle().readBigUInt64LE().toString(),
        versions:{electron:process.versions.electron,chrome:process.versions.chrome}}
    })
    const native=async(action,args=[])=>{
      const {stdout,stderr}=await execute('pwsh.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'windows-native-input.ps1'),
        '-WindowHandle',report.native.handle,'-OwnedProcessId',String(report.native.process),'-Action',action,...args],
        {windowsHide:true,timeout:30000,maxBuffer:1024*1024})
      assert.equal(stderr.trim(),'')
      const result=JSON.parse(stdout.trim());report.actions.push(result);return result
    }
    const capture=async name=>{
      const file=path.join(output,name+'.png'),result=await native('capture',['-OutputFile',file])
      const bytes=await fs.readFile(file);report.captures.push({...result,bytes:bytes.length,sha256:digest(bytes)})
    }
    const value=index=>read(index,'document.querySelector('+JSON.stringify(selector)+').value')
    const matches=(index,expected)=>until(async()=>await value(index)===expected,'Native '+kind+' field '+index+' did not match the owned input')
    const stable=()=>Promise.all([0,1].map(index=>read(index,
      '({document:window.documentId||window.instance,url:location.href,cookie:document.cookie,local:localStorage.account||localStorage.test||null,session:sessionStorage.account||sessionStorage.test||null})')))
    const initial=await Promise.all([0,1].map(value))
    report.identitiesBefore=await identities();report.documentsBefore=await stable();report.valuesBefore=initial
    assert.ok(report.documentsBefore.every(row=>typeof row.document==='string'&&row.document.length>0),
      'Every original owned document must expose its instance marker')
    assert.equal(new Set(report.documentsBefore.map(row=>row.document)).size,2,'The original documents must be distinct')
    for(const index of [0,1])await read(index,`(()=>{window.__qaNativeKeyboard=[];document.querySelector(${JSON.stringify(selector)}).addEventListener('input',e=>window.__qaNativeKeyboard.push({trusted:e.isTrusted,type:e.inputType,data:e.data}));return true})()`)
    const shellFields=()=>page.evaluate(()=>[...document.querySelectorAll('#address,#search')].map(input=>[input.id,input.value]))
    report.shellFields=[]
    await activate(0,native)
    const firstShell=await shellFields()
    await native('key',['-Key','A','-Modifier','control'])
    await native('text',['-Text','Wut ไทย'])
    await matches(0,'Wut ไทย');await matches(1,initial[1])
    await native('key',['-Key','ArrowLeft','-Modifier','shift'])
    await native('text',['-Text','X'])
    await matches(0,'Wut ไทX')
    await native('key',['-Key','Backspace'])
    await matches(0,'Wut ไท')
    await native('key',['-Key','A','-Modifier','control'])
    await native('text',['-Text','กุ้ง'])
    await matches(0,'กุ้ง');await matches(1,initial[1]);await capture('first-thai')
    const firstAfter=await shellFields()
    assert.deepEqual(firstAfter,firstShell,'First-pane typing escaped into a launcher field')
    report.shellFields.push({pane:0,before:firstShell,after:firstAfter})
    await activate(1,native)
    const secondShell=await shellFields()
    await native('key',['-Key','A','-Modifier','control'])
    await native('text',['-Text','Second English ไทย'])
    await matches(1,'Second English ไทย');await matches(0,'กุ้ง');await capture('second-english-thai')
    assert.deepEqual(await stable(),report.documentsBefore,'Typing replaced an original document or changed account storage')
    assert.deepEqual(await identities(),report.identitiesBefore,'Typing changed tab/profile/session identities')
    const secondAfter=await shellFields()
    assert.deepEqual(secondAfter,secondShell,'Second-pane typing escaped into a launcher field')
    report.shellFields.push({pane:1,before:secondShell,after:secondAfter})
    report.inputEvents=await Promise.all([0,1].map(index=>read(index,'window.__qaNativeKeyboard')))
    assert.ok(report.inputEvents.every(events=>events.length>0&&events.every(event=>event.trusted)),'Owned fields did not receive native trusted edits')
    report.valuesAfter=await Promise.all([0,1].map(value))
    // Restore the original first-pane selection so the pre-existing network
    // navigation/failover checks continue with the same target and ordering.
    await page.locator('#pane-tabs button').nth(1).click()
    report.finishedAt=Date.now();report.status='passed'
  }catch(error){failure=error;report.status='failed';report.failure={message:error.message,stack:error.stack}}
  await save()
  if(failure)throw failure
  return report
}

async function exerciseLocal({app,page,read,point,focus,identities,output}) {
  return exercise({app,page,read,identities,output,kind:'Local',selector:'#text-target',
    activate:async(index,native)=>{
      await page.locator('#pane-tabs button').nth(index+1).click()
      await focus(index)
      const position=await point(index,'#text-target')
      await native('click',['-X',String(position.x),'-Y',String(position.y)])
      await until(()=>read(index,'document.activeElement?.id==="text-target"'),'Native Local field did not own focus')
      assert.equal(await page.locator('wut-keyboard:visible').count(),0,'Local field activation opened Wut Keyboard automatically')
      assert.equal(await read(index,'document.querySelector("#text-target").inputMode'),'','Native Local input mode was suppressed')
    }})
}

async function exerciseCloud({app,page,frames,remotes,output}) {
  return exercise({app,page,output,kind:'Cloud',selector:'input',read:(index,code)=>remotes[index].evaluate(code),
    identities:()=>page.evaluate(async()=>(await wutDesktop.loadCloudTabs()).map(row=>({id:row.id,launcherId:row.launcherId,target:row.target,url:row.url}))),
    activate:async(index,native)=>{
      await page.locator('#pane-tabs button').nth(index+1).click()
      const frame=frames[index]
      // A retained split-pane frame remains Online during Auto Fit. Do not
      // calculate an OS click from its old letterbox after maximizing a tab.
      await frame.waitForFunction(()=>{
        const image=document.querySelector('#snapshot'),stage=document.querySelector('main')
        const w=stage.clientWidth,h=stage.clientHeight
        return wutTab.info().status==='Online'&&w>0&&h>0&&!image.hidden&&
          image.width>0&&image.height>0&&Number(image.dataset.frame)>0&&
          Math.abs(image.width*h-image.height*w)<=2*Math.max(w,h)
      })
      const pane=await frame.locator('main').evaluate(e=>[e.clientWidth,e.clientHeight])
      await remotes[index].waitForFunction(([w,h])=>innerWidth===w&&innerHeight===h,pane)
      const field=await remotes[index].locator('input').boundingBox(),viewport=await remotes[index].evaluate(()=>({width:innerWidth,height:innerHeight}))
      assert.ok(field&&field.width>0&&field.height>0)
      const rect=await frame.locator('#snapshot').boundingBox()
      assert.ok(rect&&rect.width>0&&rect.height>0)
      const dimensions=await frame.locator('#snapshot').evaluate(image=>({width:image.width,height:image.height}))
      // Mirror the actual receiver's measured letterbox transform. Captured
      // canvas dimensions can be rounded independently of the Host viewport.
      const ratio=dimensions.width/dimensions.height,width=Math.min(rect.width,rect.height*ratio),height=width/ratio
      const shell=await page.evaluate(()=>({width:innerWidth,height:innerHeight}))
      const x=(rect.x+(rect.width-width)/2+(field.x+field.width/2)/viewport.width*width)/shell.width
      const y=(rect.y+(rect.height-height)/2+(field.y+field.height/2)/viewport.height*height)/shell.height
      await app.evaluate(({BrowserWindow})=>{const window=BrowserWindow.getAllWindows().find(row=>row.webContents.getURL()==='wut://app/');window.focus();window.webContents.focus()})
      await native('click',['-X',String(x),'-Y',String(y)])
      await frame.waitForFunction(()=>document.hasFocus()&&document.activeElement?.hasAttribute('data-wut-proxy'))
      assert.equal(await frame.locator('wut-keyboard:not([hidden])').count(),0,'Cloud activation opened Wut Keyboard automatically')
    }})
}

module.exports={exerciseLocal,exerciseCloud}
