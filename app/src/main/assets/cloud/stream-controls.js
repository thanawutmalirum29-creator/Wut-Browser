// Settings contain preferences only. Session IDs, connection codes, URLs and
// input events never go into the scheduler, cross-view storage or its UI.
;(() => {
  'use strict'
  const { Budget, config, pane, preset, rates, intervals, heights, focusModes, policies } = WutStream
  const key = 'wut.stream.v1.'
  function read(name, fallback) {
    try { return JSON.parse(localStorage.getItem(key+name)) ?? fallback } catch { return fallback }
  }
  function write(name, data) {
    try { localStorage.setItem(key+name,JSON.stringify(data)); return true } catch { return false }
  }
  // Web and Desktop keep same-origin receivers in one shell. Standalone
  // Android WebViews share the trusted asset origin but have separate globals.
  let shell = window
  try { if (parent.document && parent.location.origin === location.origin) shell = parent } catch {}
  function group() {
    if (!shell.wutStreamGroup) {
      const budget = new Budget(read('config',{}))
      const saved = read('caps',{})
      budget.ledger = { ...budget.ledger, hour:saved.hour, day:saved.day,
        hourBytes:Number(saved.hourBytes)||0, dayBytes:Number(saved.dayBytes)||0 }
      shell.wutStreamGroup = { budget, clients:new Map() }
    }
    return shell.wutStreamGroup
  }
  const shared = group()
  const solo = window === shell && location.hostname === 'wut-cloud.invalid'
  // A Web Lock serializes callers, but localStorage in another renderer can
  // still return a stale copy and resurrect an already settled image request.
  // Keep all screens' counters and permits in one atomic read/write record.
  let database
  function openLedger() {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open(key+'controller',1)
      request.onupgradeneeded = () => request.result.createObjectStore('leases')
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); database = undefined }
        db.onclose = () => { database = undefined }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => { request.onsuccess = () => request.result.close(); resolve(null) }
    }).catch(()=>null)
  }
  function transact(fn) {
    if (!solo || !navigator.locks?.request) return fn(shared.budget)
    return navigator.locks.request(key+'controller', async () => {
      const db = await (database ??= openLedger())
      let value, snapshot
      function apply(saved) {
        if (saved && Date.now()-saved.time < 90000 && Array.isArray(saved.views)) {
          try { shared.budget = new Budget(read('config',{}),saved) } catch {}
        }
        value = fn(shared.budget)
        snapshot = {...shared.budget.export(),time:Date.now()}
        return snapshot
      }
      // Keep the previous Web Lock fallback for storage-restricted devices.
      // A failed write must never run the mutation or consume a ticket twice.
      function fallback() {
        write('leases',snapshot ?? apply(read('leases',null)))
        return value
      }
      if (!db) return fallback()
      return new Promise((resolve,reject) => {
        let tx, failed = false
        try { tx = db.transaction('leases','readwrite',{durability:'relaxed'}) }
        catch { database = undefined; resolve(fallback()); return }
        const store = tx.objectStore('leases')
        const get = store.get('group')
        get.onsuccess = () => {
          try { store.put(apply(get.result),'group') }
          catch (error) { failed = true; tx.abort(); reject(error) }
        }
        tx.oncomplete = () => resolve(value)
        tx.onabort = () => {
          if (failed) return
          database = Promise.resolve(null)
          try { resolve(fallback()) } catch (error) { reject(error) }
        }
      })
    })
  }
  const money = n => (n/1e6).toFixed(3)+' MB'
  const labelRate = v => v>=1000 ? v/1000+' Mbps' : v+' kbps'
  const fields = (keys, labels) => keys.map((v,i) => [v,labels[i]])
  const fragment = (tag, text) => {
    const el = document.createElement(tag)
    if (text !== undefined) el.textContent = text
    return el
  }
  function create({ tr, session, website, wake, save, setVideo, active, managed = false, initialHeight, fixedGame = () => false }) {
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    const panel = document.querySelector('#smart-stream')
    const rate = document.querySelector('#rate')
    const automatic = new Option(tr('Snapshot · Auto (1–10 FPS)', 'Snapshot · อัตโนมัติ (1–10 FPS)'), 'auto')
    automatic.hidden = automatic.disabled = true
    rate.add(automatic, 0)
    let view = pane(), max = 0, adaptiveFps = false, negotiated = false, canFit = false, rtc = false, joined = false, ended = false
    let latest = true, sharp = false, demand = false, probe, lastCheck = 0, previous, lastResult, details, storageError = false
    let changedAt = 0, decoded = 0, repeated = 0, total = 0, paints = 0, began = 0, targetPeriod = 0
    const store = (name,v) => { if (!write(name,v)) storageError = true }
    let secondary = false
    let peerRates
    const canVideo = fps => rtc && (!peerRates || peerRates.includes(fps)) && !shared.budget.rate && !view.limit &&
      !['kb64','kb128','kb512'].includes(session()?.mode) &&
      delivery() === 'adaptive' && shared.budget.config.share === 'equal' &&
      !['capHour','capDay','capSession'].some(n=>shared.budget.config[n])
    const legacyHeights = [144,240,360,480,720,1080]
    const captureHeight = height => max ? Math.min(max,height) :
      legacyHeights.filter(value=>value<=height).at(-1) || 144
    const interval = seconds => Math.max(max ? .1 : 1,seconds)
    const delivery = () => !max && view.delivery==='change' ? 'adaptive' : view.delivery
    // Keep the user's requested targets in the session/profile. The controls
    // show effective choices; a Host downgrade must not erase those targets.
    function displayCapture() {
      const current = session()
      if (!current) return
      const snapshot = current.fps===1
      const height = document.querySelector('#height')
      for (const option of height.options) {
        option.hidden = option.disabled = snapshot && !!max && Number(option.value)>max
      }
      const unified = managed && snapshot
      // The old selector and the per-pane control now edit the same override.
      // A custom saved height may have no corresponding built-in option.
      const value = unified ? (view.height ? captureHeight(view.height) : 0)
        : snapshot ? captureHeight(current.height) : current.height
      for (const item of [...height.options]) if (item.dataset.extra && (!unified || Number(item.value)!==value)) item.remove()
      if (![...height.options].some(item=>Number(item.value)===value)) {
        const option = new Option(value ? String(value) : tr('Automatic','อัตโนมัติ'),String(value))
        option.dataset.extra = '1'
        height.add(option,0)
      }
      height.value = String(value)
      automatic.disabled = automatic.hidden = !adaptiveFps
      rate.value = current.fps>1 ? String(current.fps) : max && current.snapshotRate>1 ? 's'+current.snapshotRate :
        adaptiveFps && current.mode==='auto' && !current.fixedRate ? 'auto' : '1'
      const notice = document.querySelector('#capability')
      notice.hidden = !negotiated
      if (!negotiated) return
      const lines = [max ? tr('Snapshot targets up to ','เป้าหมายภาพ Snapshot สูงสุด ')+max+'p · 10 FPS'
        : tr('Legacy Host · snapshot target 1 FPS. Capture limit not advertised.',
          'Host รุ่นเดิม · เป้าหมาย Snapshot 1 FPS ยังไม่ประกาศเพดานความสูงภาพ')]
      if (!unified && snapshot && captureHeight(current.height)!==current.height) {
        lines.push(tr('Saved capture ','ความสูงภาพที่บันทึก ')+current.height+'p → '+captureHeight(current.height)+'p')
      }
      if (!max && current.snapshotRate>1) {
        lines.push(tr('Saved snapshot target ','เป้าหมาย Snapshot ที่บันทึก ')+current.snapshotRate+' FPS → 1 FPS')
      }
      if (view.height && captureHeight(view.height)!==view.height) {
        lines.push(tr('Saved screen capture ','ความสูงภาพรายจอที่บันทึก ')+view.height+'p → '+captureHeight(view.height)+'p')
      }
      if (interval(view.seconds)!==view.seconds) {
        lines.push(tr('Saved interval ','ช่วงเวลาที่บันทึก ')+view.seconds+' s → '+interval(view.seconds)+' s')
      }
      if (delivery()!==view.delivery) lines.push(tr('When changed → Follow network on this Host',
        'เมื่อภาพเปลี่ยน → ตามเครือข่ายบน Host นี้'))
      if (lines.length>1) lines.push(tr('Saved targets are kept. Choosing a new value replaces that target.',
        'เก็บเป้าหมายเดิมไว้ การเลือกค่าใหม่จะแทนที่เป้าหมายนั้น'))
      if (peerRates?.some(canVideo)) lines.push(tr(
        'Direct WebRTC uses the paired tab only. Snapshot resumes if the route fails.',
        'WebRTC ส่งวิดีโอโดยตรงเฉพาะแท็บที่จับคู่ ถ้าเชื่อมต่อไม่ได้จะกลับมาใช้ Snapshot'))
      notice.textContent = lines.join(' · ')
    }
    function checkVideo() {
      for (const option of rate.options) {
        if (Number(option.value)>1) option.hidden = option.disabled = !canVideo(Number(option.value))
        if (option.value.startsWith('s')) option.hidden = option.disabled = !max
      }
      displayCapture()
      if (session()?.fps>1 && !canVideo(session().fps)) setVideo()
    }
    function changed(next) {
      if (next) {
        view = pane(next)
        if (session()) { session().stream = view; save() }
      }
      cancelDemand()
      latest = !['manual','freeze'].includes(view.delivery)
      probe = undefined
      checkVideo()
      displayValues()
      wake()
    }
    async function configure(next) {
      const c = config(next)
      store('config',c)
      await transact(b => b.configure(c))
      for (const client of shared.clients.values()) client.changed()
    }
    const binding = async scope => {
      const u = new URL(website())
      const target = scope === 'host' ? session().host : scope === 'site' ? u.origin : u.origin+u.pathname
      const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scope+'|'+target))
      return 'binding.'+Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
    }
    async function join() {
      if (joined) return
      joined = true
      let prefs = session().stream
      if (!prefs) {
        for (const scope of ['game','site','host']) {
          let name
          try { name = read(await binding(scope),null) } catch {}
          const found = profiles().find(item=>item.name===name)
          if (found) { prefs = found.screen; break }
        }
      }
      view = pane(prefs ?? read('defaults',{}))
      if (managed && !session().captureV2) {
        // v0.5.5 applied the screen override last. Import only an explicit
        // legacy choice, never the 360p bootstrap size. Keep RTC independent.
        if (!view.height && session().mode==='custom') view = pane({...view,height:session().height})
        else if (!prefs && [0,144,240,360,480,720,1080].includes(initialHeight))
          view = pane({...view,height:initialHeight})
        session().captureV2 = true
        session().stream = view
        save()
      }
      began = Date.now()
      latest = !['freeze','manual'].includes(view.delivery)
      await transact(b=>b.update(id,began,{active:active(),rotate:view.rotate}))
      shared.clients.set(id,{changed})
      checkVideo()
      render()
    }
    const onStorage = event => {
      if (ended || !joined) return
      if (event.key===key+'config') { shared.budget.configure(read('config',{})); changed() }
      if (!managed && event.key===key+'defaults') changed(read('defaults',{}))
    }
    window.addEventListener('storage',onStorage)
    function leave() {
      ended = true
      window.removeEventListener('storage',onStorage)
      shared.clients.delete(id)
      void transact(b => b.drop(id))
    }
    function capabilities(result, hasVideo, allowedRates) {
      const limit = result.snapshotV2===true && [720,1080].includes(result.maxSnapshot) ? result.maxSnapshot : 0
      const enabled = result.autoFit===true
      const video = hasVideo===true || !!allowedRates?.length
      const adaptive = !!limit && result.adaptiveFps === 10
      if (negotiated && max===limit && rtc===video && enabled===canFit && adaptiveFps===adaptive &&
          peerRates?.join()===allowedRates?.join()) return
      peerRates = allowedRates
      adaptiveFps = adaptive
      negotiated = true
      max = limit
      rtc = video
      canFit = enabled
      checkVideo()
      if (joined) render()
    }
    function fit(w,h) {
      if (!canFit || view.view==='fit') return [w,h]
      if (view.view==='custom') return [view.width,view.rows]
      return view.view==='portrait' ? [Math.min(w,h),Math.max(w,h)] : [Math.max(w,h),Math.min(w,h)]
    }
    function interact() {
      if (!joined || ended) return
      void transact(b=>b.interact(id,Date.now()))
      if (view.delivery==='input' || view.interaction && !['manual','freeze'].includes(view.delivery)) latest = true
    }
    function visibility() {
      if (!joined || ended) return
      const visible = active()
      void transact(b=>b.update(id,Date.now(),{active:visible}))
      if (visible && !['freeze','manual'].includes(view.delivery)) latest = true
    }
    function manual(hd) {
      // Waking cancels the preceding user intent before this new one-shot
      // is established. Timers cannot consume it until this call returns.
      wake()
      latest = demand = true
      sharp = hd
    }
    function adjust(plan, autoPeriod, load = 0, paneBudget = 0) {
      if (!joined) return plan
      const c = shared.budget.config
      const main = shared.budget.focus === id
      const target = {...plan}
      if (adaptiveFps && autoPeriod && delivery()==='adaptive') {
        if (!view.limit && !shared.budget.rate) {
          target.period = autoPeriod
          target.jpeg = Math.min(target.jpeg,62)
          if (shared.budget.yieldToInput(id,Date.now())) {
            target.period = Math.max(target.period,500)
            target.height = Math.min(target.height,240)
            target.jpeg = Math.min(target.jpeg,48)
          }
        }
        // Only reduce an automatic request. The explicit image overrides
        // below and the byte/cap ledger keep their original precedence.
        if (load) {
          target.height = Math.min(target.height,load === 2 ? 180 : 240)
          target.jpeg = Math.min(target.jpeg,load === 2 ? 38 : 48)
          target.period = Math.max(target.period,autoPeriod)
        }
      }
      // Native split view hints apply to automatic snapshots only. Keep manual
      // image controls, input-driven refreshes and the shared ledger authoritative.
      if (paneBudget && active() && !latest && !sharp && !view.limit && c.preferActive &&
          c.focus==='touch' && delivery()==='adaptive' && session().mode==='auto') {
        const compact = paneBudget === 2
        target.period = Math.max(target.period,compact ? 1000 : 500)
        target.height = Math.min(target.height,compact ? 240 : 360)
        target.jpeg = Math.min(target.jpeg,compact ? 42 : 52)
      }
      // Web split view is a set of independent receiver documents. Keep
      // text legible on a high-DPI display and shed automatic frames first.
      // A user's explicit limits, delivery policy and budget still win.
      if (managed && max && active() && !view.limit && !shared.budget.rate && !plan.kbps &&
          (session().mode==='auto' || session().mode==='custom')) {
        if (!view.height) target.height = secondary ? 480 : 720
        if (session().mode==='auto') target.jpeg = Math.max(target.jpeg,72)
        if (autoPeriod && delivery()==='adaptive' && (load || secondary))
          target.period = Math.max(target.period, load===2 || secondary ? 1000 : 500)
      }
      if (view.seconds && view.delivery === 'interval') target.period = interval(view.seconds)*1000
      if (view.height) target.height = view.height
      if (managed && plan.kbps) target.height = Math.min(target.height,plan.height)
      if (view.jpeg) target.jpeg = view.jpeg
      if (!main && c.share==='priority') target.period = Math.max(target.period,c.secondary*1000)
      if (sharp) { target.height = max || 1080; target.jpeg = 88 }
      if (delivery()==='adaptive' && !sharp && shared.budget.rate && session().mode==='auto') {
        const per = shared.budget.rate / Math.max(1,[...shared.budget.views.values()].filter(r=>r.active).length)
        if (per<=512) {
          const height = per<=8 ? 64 : per<=16 ? 96 : per<=32 ? 120 : per<=64 ? 144 : per<=128 ? 240 : 360
          target.height = Math.min(height,target.height)
          target.jpeg = Math.min(target.jpeg,per<=32 ? 30 : per<=128 ? 42 : 60)
        }
      }
      const usage = shared.budget.usage(Date.now())
      if (usage.action==='slower') target.period = Math.max(5000,target.period*3)
      if (usage.action==='lower') { target.height = Math.min(180,target.height); target.jpeg = 34 }
      if (!active() && view.background) {
        target.period = Math.max(target.period,view.background*1000)
        target.height = Math.min(target.height,144)
      }
      target.height = captureHeight(target.height)
      if (!max) target.period = Math.max(1000,target.period)
      targetPeriod = target.period
      return target
    }
    // Metadata keeps the existing session alive, without requesting imagery.
    // A change probe asks a V2 host for a 64p hash only.
    async function permit(hidden,video,now,lastSnapshot,period,networkWait,ownsIntent) {
      const c = shared.budget.config
      const hold = ['manual','freeze','input'].includes(view.delivery) && !latest
      const background = hidden && !!view.background && !video
      const change = max && !latest && (view.delivery==='change' ||
        (['change','hybrid'].includes(c.focus) && shared.budget.focus !== id))
      const probeOnly = !!change && (!hidden || background) && !video && !hold
      const idle = hidden && !background || video || hold
      const remain = Math.max(networkWait,latest ? 0 : period-(now-lastSnapshot))
      const requestTime = Date.now()
      let grant
      if (!idle && remain<=0) {
        grant = await transact(b=>b.admit(id,requestTime,{active:!hidden,background,probe:probeOnly,
          rotate:view.rotate,limit:view.limit,weight:view.weight}))
        if (grant.ticket) {
          // A newer gesture may arrive while another WebView holds the
          // budget lock. Settle the obsolete admission without consuming
          // that newer request's one-shot or Sharp state.
          if (!ownsIntent()) return {ticket:grant.ticket,probe:probeOnly}
          const forced = latest, hd = sharp
          latest = false
          sharp = false
          demand = false
          return {ticket:grant.ticket,probe:probeOnly,forced,sharp:hd}
        }
      }
      const sleep = grant?.wait ?? (idle ? (video ? 10000 : 20000) : Math.ceil(remain))
      const untilCheck = lastCheck + (video ? 10000 : 20000) - requestTime
      const ms = Math.min(sleep,Math.max(0,untilCheck))
      if (ms>0 && !(hidden && !background && !previous)) return {sleep:ms}
      previous = hidden
      lastCheck = requestTime
      await transact(b=>b.update(id,requestTime,{active:!hidden,rotate:view.rotate,background}))
      return {metadata:true,wait:Math.max(1,Math.min(20000,sleep))}
    }
    function retry(permit) {
      if (!permit?.forced || !joined || ended || !active()) return
      latest = true
      sharp ||= permit.sharp
      demand = true
    }
    function cancelDemand() {
      if (!demand) return
      latest = sharp = demand = false
    }
    function settle(permit,bytes,result,current = false) {
      if (!permit?.ticket) return
      const now = Date.now()
      const signal = permit.probe && result?.hash && probe !== result.hash
      if (permit.probe && result?.hash) {
        probe = result.hash
        if (signal && current) latest = true
      }
      if (!result && current) retry(permit)
      if (result) {
        lastCheck = now
        previous = false
        lastResult = { captureMs:result.captureMs, encodeMs:result.encodeMs, queueMs:result.queueMs }
        if (!result.data && !permit.probe) repeated++
      }
      return transact(b => {
        b.settle(id,permit.ticket,now,bytes,!!(result?.data || signal),result?.hash)
        const {hour,day,hourBytes,dayBytes} = b.ledger
        if (b.config.capDay || b.config.capHour) store('caps',{hour,day,hourBytes,dayBytes})
        if (ended) b.drop(id)
      })
    }
    function painted(bytes,delay) {
      changedAt=Date.now()
      paints++
      total+=bytes
      decoded=delay
    }
    function metrics() {
      if (!details || !joined || document.querySelector('#details').hidden) return
      const now = Date.now()
      const group = shared.budget
      const usage = group.usage(now)
      const row = group.views.get(id)
      const kb = usage.bytes / Math.max(1,now-usage.since)
      const age = changedAt ? ((now-changedAt)/1000).toFixed(1)+' s' : '—'
      const lines = [
        (id===group.focus ? tr('Streaming focus','จอหลักรับภาพ') : tr('Secondary','จอรอง'))+' · '+group.views.size+tr(' screens',' จอ'),
        tr('Frames received · visit average','ภาพใหม่ · เฉลี่ยทั้งรอบ')+' '+paints+' · '+(paints*1000/Math.max(1,now-began)).toFixed(2)+' FPS',
        tr('Last change','ภาพเปลี่ยนล่าสุด')+' '+age+' · '+tr('Unchanged','ภาพเดิม')+' '+repeated,
        tr('This screen','จอนี้')+' '+money(row?.bytes||0)+' · '+tr('Mean JPEG','JPEG เฉลี่ย')+' '+(paints ? Math.round(total/paints/1000)+' KB' : '—'),
        tr('All snapshot replies','ข้อมูลตอบกลับภาพรวม')+' '+money(usage.bytes),
        kb.toFixed(1)+' KB/s · '+(kb*.06).toFixed(2)+' MB/min · '+(kb*3.6).toFixed(1)+' MB/h',
      ]
      if (group.config.auto) lines.push(tr('Auto target ','เป้าหมายอัตโนมัติ ')+labelRate(group.rate))
      if (targetPeriod) lines.push(tr('Target ','เป้าหมาย ')+(['freeze','manual','input'].includes(view.delivery) ? tr('On demand','เมื่อร้องขอ') : (1000/targetPeriod).toFixed(3)+' FPS'))
      if (paints) lines.push(tr('Decode + draw','ถอดรหัสและวาด')+' '+decoded.toFixed(1)+' ms')
      for (const [name,text] of [['captureMs','Capture'],['encodeMs','Encode'],['queueMs','Queue']]) {
        const v = lastResult?.[name]
        if (Number.isInteger(v) && v>=0 && v<=120000) lines.push(text+' '+v+' ms')
      }
      if (usage.level) lines.push(tr('Highest usage','การใช้เทียบเพดานสูงสุด')+' '+(usage.level*100).toFixed(1)+'%')
      if (usage.action) lines.push(tr('Near limit','ใกล้ถึงเพดาน')+' · '+field('action').selectedOptions[0].textContent)
      if (storageError) lines.push(tr('Settings are temporary','บันทึกค่าถาวรไม่ได้'))
      details.textContent = lines.join('\n')
    }
    const field = name => panel.querySelector('#stream-'+name)
    const allFields = new Set()
    const screenFields = new Set()
    const profiles = () => {
      const items = read('profiles',[])
      return Array.isArray(items) ? items.filter(it=>typeof it?.name==='string' && it.screen && it.all) : []
    }
    function render() {
      panel.replaceChildren()
      allFields.clear()
      screenFields.clear()
      const section = (en,th) => {
        const box = fragment('details')
        box.append(fragment('summary',tr(en,th)))
        panel.append(box)
        return box
      }
      function add(box,name,label,el) {
        const line = fragment('label',label)
        el.id='stream-'+name
        line.append(el)
        box.append(line)
        return el
      }
      function options(box,name,label,rows) {
        const el=add(box,name,label,fragment('select'))
        for (const [v,title] of rows) el.add(new Option(title,String(v)))
        return el
      }
      function num(box,name,label,low,high,step=1) {
        return add(box,name,label,Object.assign(fragment('input'),{type:'number',min:low,max:high,step}))
      }
      const toggle=(box,n,l)=>add(box,n,l,Object.assign(fragment('input'),{type:'checkbox'}))
      function button(box,name,en,th,fn) {
        const el=fragment('button',tr(en,th))
        el.type='button'
        el.id='stream-'+name
        el.onclick=fn
        box.append(el)
      }
      const line=fragment('div')
      line.className='stream-quick'
      panel.append(line)
      button(line,'main','Make primary','จอหลักรับภาพ',async()=>{
        await transact(b=>b.select(id,Date.now()))
        manual(false)
      })
      button(line,'refresh','Refresh','ภาพล่าสุด',()=>manual(false))
      button(line,'sharp','Sharp once','ภาพชัดครั้งเดียว',()=>manual(true))
      button(line,'pause','Freeze','หยุดภาพ',()=>changed({...view,delivery:view.delivery==='freeze'?'adaptive':'freeze'}))
      const main = section('All screens','ทุกจอ')
      const usage = tr('Snapshot reply budget, not total traffic. 4–32 kbps is experimental.','งบข้อมูลตอบกลับภาพ ไม่รวมทราฟฟิกอื่น 4–32 kbps เป็นโหมดทดลอง')
      main.append(fragment('small',usage))
      options(main,'budget',tr('Image budget','งบภาพ'),[
        ['auto',tr('Auto · adaptive','อัตโนมัติ')],['0',tr('Unlimited','ไม่จำกัด')],
        ...rates.map(r=>[r,labelRate(r)]),['custom',tr('Custom','กำหนดเอง')]])
      num(main,'limit','kbps',0,1000000,.1)
      options(main,'share',tr('Distribution','แบ่งงบ'),fields(policies,
        tr(['Equal','Prioritize primary','By weight','Primary only','Sequential'],['เท่ากัน','เน้นจอหลัก','ตามน้ำหนัก','จอหลักเท่านั้น','ทีละจอ'])))
      options(main,'focus',tr('Streaming focus','โฟกัสภาพ'),fields(focusModes,
        tr(['Last touched','Manual','Locked','Rotate','Change detection','Oldest first','Smart hybrid'],
          ['แตะล่าสุด','เลือกเอง','ล็อก','หมุนเวียน','ภาพเปลี่ยน','ภาพเก่าสุด','ผสมอัตโนมัติ'])))
      toggle(main,'preferActive',tr('Auto · slow other screens for 3 s after input','อัตโนมัติ · ลดงานจออื่น 3 วินาทีหลังแตะ'))
      num(main,'seconds',tr('Rotate (s)','หมุนทุก (วิ)'),1,86400)
      num(main,'secondary',tr('Secondary (s)','จอรอง (วิ)'),.1,86400,.1)
      main.append(fragment('small',tr('Reserve capacity. Only snapshot replies are paced. Audio is not transmitted by this receiver.',
        'กำหนดส่วนสำรอง จำกัดเฉพาะข้อมูลตอบกลับภาพ ตัวรับนี้ไม่ส่งเสียง')))
      num(main,'image',tr('Image %','ภาพ %'),1,100)
      num(main,'control',tr('Controls %','ควบคุม %'),0,99)
      num(main,'audio',tr('Audio reserve %','สำรองเสียง %'),0,99)
      const system=fragment('small')
      system.id='stream-system'
      main.append(system)
      for (const [id,en,th] of [['capHour','hour','ชั่วโมง'],['capDay','day','วัน'],['capSession','session','รอบ']]) {
        num(main,id,'MB / '+tr(en,th),0,1e9,.01)
      }
      main.append(fragment('small',tr('0 = off · UTC · act from 90%, pause at 100% · a final frame can exceed the target.',
        '0 คือปิด · UTC · เตือนหรือลดเมื่อถึง 90% พักที่ 100% ภาพสุดท้ายอาจเกินงบ')))
      options(main,'action',tr('At threshold','เมื่อถึงเกณฑ์'),fields(['warn','lower','slower','pause'],
        tr(['Warn','Reduce quality','Slow down','Pause'],['เตือน','ลดคุณภาพ','ลดความถี่','หยุดรับภาพ'])))
      for (const name of Object.keys(config())) if (!['auto','system'].includes(name)) allFields.add(name)
      const screen = section('This screen','เฉพาะจอนี้')
      const mode = [['adaptive',tr('Follow network','ตามเครือข่าย')],['interval',tr('Interval','ตามเวลา')],
        ['input',tr('On interaction','เมื่อควบคุม')],['manual',tr('On demand','เมื่อร้องขอ')],['freeze',tr('Freeze','หยุดภาพ')]]
      if (max) mode.push(['change',tr('When changed','เมื่อภาพเปลี่ยน')])
      options(screen,'delivery',tr('Receive','รับภาพ'),mode)
      options(screen,'interval',tr('Interval','ช่วงเวลา'),[...(max ? [10,5,2].map(n=>[1/n,n+' FPS']) : []),
        ...intervals.map(n=>[n,n+' s']),['custom',tr('Custom','กำหนดเอง')]])
      num(screen,'intervalValue',tr('Seconds','วินาที'),max ? .1 : 1,86400,.1)
      const supported = max ? heights.filter(v=>v<=max) : legacyHeights
      options(screen,'resolution',tr('Capture','ความสูงภาพ'),[[0,managed ? tr('Automatic','อัตโนมัติ') : tr('Use above','ใช้ค่าด้านบน')],
        ...supported.map(n=>[n,n+'p']),...(max?[['custom',tr('Custom','กำหนดเอง')]]:[])])
      num(screen,'height','px',64,max || 1080)
      num(screen,'jpeg',tr('JPEG · 0 auto','JPEG · 0 อัตโนมัติ'),0,90)
      num(screen,'tabLimit',tr('Tab kbps · 0 off','จอนี้ kbps · 0 ปิด'),0,1000000,.1)
      num(screen,'weight',tr('Weight','น้ำหนัก'),1,100)
      toggle(screen,'rotate',tr('Include in rotation','ร่วมหมุนเวียน'))
      toggle(screen,'interaction',tr('Refresh after input','รับภาพหลังแตะ'))
      num(screen,'background',tr('Hidden (s) · 0 off','จอซ่อน (วิ) · 0 หยุด'),0,86400)
      if (canFit && !fixedGame()) {
        options(screen,'view',tr('Game viewport','ขนาดหน้าเกม'),fields(['fit','portrait','landscape','custom'],
          tr(['Auto Fit','Portrait','Landscape','Custom'],['พอดีจอ','แนวตั้ง','แนวนอน','กำหนดเอง'])))
        num(screen,'width',tr('Width','กว้าง'),64,2048)
        num(screen,'rows',tr('Height','สูง'),64,2048)
      }
      for (const n of Object.keys(pane())) if (n!=='seconds' && n!=='limit' && field(n)) screenFields.add(n)
      const paneButtons=fragment('div')
      paneButtons.className='stream-quick'
      screen.append(paneButtons)
      if (!managed) button(paneButtons,'copy','Apply to all','ใช้กับทุกจอ',()=>{
        store('defaults',view)
        for (const client of shared.clients.values()) client.changed(view)
      })
      button(paneButtons,'reset','Reset screen','คืนค่าจอนี้',()=>changed(pane()))
      const sets=section('Presets & profiles','ชุดการตั้งค่าและโปรไฟล์')
      options(sets,'preset',tr('Preset','ชุดตั้งค่า'),[['',tr('Choose','เลือก')], ...fields(Object.keys(preset),
        tr(['Ultra Extreme Saver','Ultra Saver','Data Saver','Text Gaming','Smart Focus','Sequential Multi-Screen','Balanced','High Quality','Performance','Manual','Freeze View'],
           ['ประหยัดสูงสุด','ประหยัดมาก','ประหยัดข้อมูล','เกมข้อความ','โฟกัสอัจฉริยะ','หลายจอทีละภาพ','สมดุล','คมชัด','ประสิทธิภาพ','กำหนดเอง','หยุดภาพ']))])
      const list=options(sets,'profile',tr('Saved','ที่บันทึก'),[['',tr('Choose','เลือก')]])
      const name=add(sets,'name',tr('Name','ชื่อ'),Object.assign(fragment('input'),{type:'text',maxLength:40,autocomplete:'off'}))
      const refill = selected=>{
        list.length=1
        for (const item of profiles()) list.add(new Option(item.name,item.name))
        list.value=selected
      }
      refill('')
      const presetButtons=fragment('div')
      presetButtons.className='stream-quick'
      sets.append(presetButtons)
      button(presetButtons,'save','Save / copy','บันทึก / สำเนา',()=>{
        const title=name.value.trim()
        if (!title) { name.focus(); return }
        const next = profiles().filter(item=>item.name!==title)
        next.push({name:title,screen:view,all:shared.budget.config})
        store('profiles',next)
        refill(title)
        metrics()
      })
      button(presetButtons,'delete','Delete','ลบ',()=>{
        if (!list.value) return
        store('profiles',profiles().filter(item=>item.name!==list.value))
        name.value=''
        refill('')
      })
      options(sets,'scope',tr('Apply on open','ใช้เมื่อเปิด'),fields(['site','game','host'],
        tr(['Website','Game path','Host'],['เว็บไซต์','เส้นทางเกม','เครื่อง Host'])))
      button(sets,'bind','Bind screen profile','ผูกโปรไฟล์รายจอ',async()=>{
        try {
          const k=await binding(field('scope').value)
          store(k,list.value || null)
          field('bound').textContent = list.value || tr('Removed','ยกเลิกแล้ว')
        } catch { field('bound').textContent=tr('Unavailable','ไม่พร้อมใช้งาน') }
      })
      const bound=fragment('small')
      bound.id='stream-bound'
      sets.append(bound)
      details=fragment('div')
      details.id='stream-metrics'
      details.setAttribute('aria-live','off')
      panel.append(details)
      panel.onchange = async event => {
        const el = event.target
        const prop = el.id.slice(7)
        if (!el.checkValidity()) { el.reportValidity(); return }
        const value = el.type==='checkbox' ? el.checked : el.type==='number' ? el.valueAsNumber : el.value
        if (prop==='preset' && Object.hasOwn(preset,value)) {
          const p=preset[value]
          await configure({...shared.budget.config,...p,seconds:shared.budget.config.seconds,limit:p.limit||0,auto:false,focus:p.focus||'touch',share:p.share||'equal'})
          changed({...p,limit:0})
        } else if (prop==='profile') {
          const found=profiles().find(item=>item.name===value)
          if (found) { name.value=value; await configure(found.all); changed(found.screen) }
        } else if (prop==='budget') {
          if (value==='custom') return custom('limit')
          await configure({...shared.budget.config,auto:value==='auto',limit:value==='auto'?0:Number(value)})
        } else if (allFields.has(prop)) {
          await configure({...shared.budget.config,[prop]:value,...(prop==='limit'?{auto:false}:{})})
        } else if (prop==='interval' || prop==='intervalValue') {
          if (value==='custom') return custom('intervalValue')
          changed({...view,seconds:Number(value),delivery:'interval'})
        } else if (prop==='resolution') {
          if (value==='custom') return custom('height')
          changed({...view,height:Number(value)})
        } else if (prop==='tabLimit') changed({...view,limit:value})
        else if (screenFields.has(prop)) {
          const v=pane({...view,[prop]:value})
          if (v.view==='custom' && (v.width*v.rows>2400000 || Math.max(v.width,v.rows)>8*Math.min(v.width,v.rows))) {
            field('view').value=view.view
            document.querySelector('#notice').textContent=tr('Viewport limit 2.4 MP and 8:1','พื้นที่ภาพสูงสุด 2.4 ล้านพิกเซล อัตราส่วนไม่เกิน 8 ต่อ 1')
            return
          }
          changed(v)
        }
      }
      displayValues()
      metrics()
    }
    function custom(name) {
      field(name).parentElement.hidden=false
      field(name).focus()
    }
    function displayValues() {
      displayCapture()
      if (!field('budget')) return
      const c = shared.budget.config
      const set=(name,value)=>{
        const el=field(name)
        if (el.type==='checkbox') el.checked=value
        else el.value=String(value)
      }
      const choice=(name,value,custom)=>{
        const el=field(name)
        set(name,value)
        if (el.selectedIndex===-1) set(name,'custom')
        field(custom).parentElement.hidden=el.value!=='custom'
      }
      for (const k of allFields) set(k,c[k])
      for (const k of screenFields) set(k,view[k])
      choice('budget',c.auto?'auto':c.limit,'limit')
      const height = view.height ? captureHeight(view.height) : 0
      choice('resolution',height,'height')
      set('height',height)
      choice('interval',interval(view.seconds),'intervalValue')
      set('intervalValue',interval(view.seconds))
      set('delivery',delivery())
      set('tabLimit',view.limit)
      field('system').textContent=tr('System reserve ','สำรองระบบ ')+c.system+'%'
      field('pause').textContent=view.delivery==='freeze'?tr('Resume','รับภาพต่อ'):tr('Freeze','หยุดภาพ')
      for (const k of ['width','rows']) if (field(k)) field(k).parentElement.hidden=view.view!=='custom'
    }
    function setScreen(update) {
      if (!managed || !joined || ended || session()?.fps!==1) return false
      const {height,jpeg,limit} = update
      if (height !== undefined && height!==0 &&
          !(Number.isInteger(height) && height>=64 && height<= (max || 720) && (max || legacyHeights.includes(height)))) return false
      if (jpeg !== undefined && !(Number.isInteger(jpeg) && (jpeg===0 || jpeg>=30 && jpeg<=90))) return false
      if (limit !== undefined && !(Number.isFinite(limit) && limit>=0 && limit<=1000000)) return false
      const next = {...view,height:height ?? view.height,jpeg:jpeg ?? view.jpeg,limit:limit ?? view.limit}
      if (next.height!==view.height || next.jpeg!==view.jpeg || next.limit!==view.limit) changed(next)
      return true
    }
    function setSecondary(value) {
      if (!managed || secondary===value) return
      secondary = value
      if (joined && !ended && active() && !view.height && session()?.fps===1 && delivery()==='adaptive') wake()
    }
    return { setScreen, setSecondary, screen:()=>({max,adaptiveFps,requested:view.height,jpeg:view.jpeg,limit:view.limit,
        groupLimit:shared.budget.rate,delivery:delivery(),secondary}),
      join, leave, capabilities, fit, interact, visibility, permit, settle, painted,
      viewportChanged:()=>{ if (joined) render() },
      metrics, adjust, canVideo, captureHeight, retry, cancelDemand, refresh:checkVideo,
      forced:()=>latest, inspect:()=>({primary:shared.budget.focus===id,delivery:view.delivery}) }
  }
  globalThis.WutStreamControls = {create}
})()
