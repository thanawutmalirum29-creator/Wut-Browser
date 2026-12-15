'use strict'

// Only the Android asset origin installs this listener. Web uses the browser's
// permission-gated Clipboard API. Clipboard data never enters storage.
if (window.WutClipboard && location.origin === 'https://wut-cloud.invalid') {
  let waiting
  WutClipboard.onmessage = ({ data }) => {
    if (!waiting) return
    if (data[0] === '1') waiting.resolve(data.slice(1))
    else waiting.reject()
    waiting = null
  }
  window.wutNativeClip = (op, text) => new Promise((resolve, reject) => {
    if (waiting) return reject()
    waiting = { resolve, reject }
    WutClipboard.postMessage(JSON.stringify({ op, text }))
  })
}

// A lane belongs to one immutable capability, even during peer replacement.
// Keep order on a healthy connection. After an ambiguous outcome, retire the
// number with a command-free fence. Never retransmit a gesture or typed text.
function controlLane(s) {
  const { origin, stopKey, sessionId } = s
  const queue = []
  let seq = 0, sending = false, closed = false, pendingKeep
  const keep = command => command.op === 'game' && command.type === 'keep'
  let generation = 0, recovering = false
  function discard() {
    generation++
    for (const item of queue.splice(0)) item.resolve(false)
  }
  function close() {
    closed = true
    discard()
  }
  function interrupt() {
    discard()
    if (WutKeyboard.target?.session === s) WutKeyboard.hide()
    // No synthetic key-up or click. The Host cancels its native holds on
    // peer replacement or when it receives the explicit release below.
    for (const [key,owner] of held) if (owner === s) held.delete(key)
    s.drag = null
    s.focus++
  }
  const terminal = error => /^4\d\d$/.test(error.message) && error.message !== '429'
  async function reconcile(before, items) {
    let synced = false
    // Recover an ACK (e.g. for a pending keyboard edit) without resending
    // input. A transport or visibility change also revokes this fast path.
    if (s.controlSync && generation === before) {
      try {
        const fence = await post(origin, 'control', stopKey, { sessionId, sync:seq })
        if (closed) return
        if (fence?.sessionId !== sessionId || fence.seq !== seq) return close()
        if (generation === before && fence.results?.length === items.length) return fence
        synced = true
      } catch (error) {
        if (terminal(error)) return close()
      }
    }
    if (closed) return
    interrupt()
    recovering = true
    if (active === s) $('notice').textContent = t('Input interrupted. Pending actions were discarded.',
      'การควบคุมขาดช่วง ยกเลิกคำสั่งค้างแล้ว')
    // An older server cannot retire an ambiguous sequence. Keep the game
    // running and decline new input until the user opens another session.
    if (!s.controlSync) {
      s.controlBlocked = true
      if (active === s) $('notice').textContent = t('Input paused. Reopen this game to regain control.',
        'พักการควบคุม เปิดเกมใหม่เพื่อควบคุมอีกครั้ง')
      return
    }
    let delay = 250
    while (!closed) {
      try {
        if (!synced) {
          const fence = await post(origin, 'control', stopKey, { sessionId, sync:seq })
          if (closed) return
          if (fence?.sessionId !== sessionId || fence.seq !== seq) return close()
        }
        synced = false
        const cleared = await post(origin, 'control', stopKey, { sessionId, seq:++seq,
          commands:[{op:'game',type:'release'}] })
        if (cleared?.sessionId !== sessionId || cleared.seq !== seq || cleared.results?.[0]?.ok !== true) return close()
        recovering = false
        return
      } catch (error) {
        if (terminal(error)) return close()
        // A failed release itself has an ambiguous number. Only the fence
        // and an idempotent cancellation can run before new input is accepted.
        await new Promise(resolve => setTimeout(resolve,delay))
        delay = Math.min(4000,delay*2)
      }
    }
  }
  async function drain() {
    if (sending || closed) return
    sending = true
    while (queue.length && !closed) {
      const items = []
      let size = 0
      while (queue.length && items.length < 64) {
        const command = queue[0].command
        const cost = JSON.stringify(command).length
        if (items.length && (cost + size > 40000 || command.op === 'copy')) break
        size += cost
        items.push(queue.shift())
        if (command.op === 'copy') break
      }
      const body = { sessionId, seq: ++seq, commands: items.map(item => item.command) }
      const before = generation
      let answer
      try {
        answer = await post(origin, 'control', stopKey, body)
        if (answer?.sessionId !== sessionId || answer?.seq !== seq || answer.results?.length !== items.length) close()
      } catch (error) {
        if (terminal(error)) close()
        else if (!closed) {
          answer = await reconcile(before,items)
          if (!answer) {
            for (const item of items) item.resolve(false)
            continue
          }
        }
      }
      if (before !== generation) {
        for (const item of items) item.resolve(false)
        continue
      }
      for (const [i, item] of items.entries()) {
        const result = answer?.results?.[i]
        if (closed || !result?.ok) { item.resolve(false); continue }
        if (!keep(item.command)) {
          s.ack = Math.round(performance.now() - item.at)
          if (typeof result.focus === 'string' && active === s && item.focus === s.focus && !s.ended) {
            if (result.focus) openKeyboard(s, result.focus, result.caret, item.command.op === 'game')
            else if (WutKeyboard.target?.session === s) WutKeyboard.hide()
          }
          item.ack?.(result.caret)
        }
        item.resolve(item.command.op === 'copy' ? result.text : true)
      }
      if (!closed && !s.ended) {
        refresh(s)
        if (s.snapshot && items.some(item => item.command.op !== 'copy' && !keep(item.command))) s.frames?.dirty()
      }
    }
    sending = false
    if (closed && !s.ended) stop(s, t('Input session ended. Check the host.', 'เซสชันรับคำสั่งสิ้นสุดแล้ว ตรวจเครื่องปลายทาง'))
  }
  function send(command, ack) {
    if (closed || recovering || s.ended || s.reconnecting || window.navigator?.onLine === false || command.text?.length > 32768) return Promise.resolve(false)
    // One heartbeat can wait behind an unknown command outcome. Do not grow
    // an offline queue, reorder user input, or change its numbered retry body.
    if (keep(command) && pendingKeep) return pendingKeep
    // Coalesce only superseded pointer positions, never edits, down or up.
    if (command.type === 'move' && queue[queue.length - 1]?.command.type === 'move') {
      queue[queue.length - 1].command = command
      return Promise.resolve(true)
    }
    const pending = new Promise(resolve => {
      queue.push({ command, resolve, at: performance.now(), focus: s.focus, ack })
      drain()
    })
    if (keep(command)) {
      pendingKeep = pending
      pending.then(() => { if (pendingKeep === pending) pendingKeep = undefined })
    }
    return pending
  }
  return { send, close, interrupt }
}

function openKeyboard(s, kind = 'text', caret, tapped = false) {
  if (!s?.control || s !== active || s.ended || document.hidden) return
  if (!tapped && WutKeyboard.target?.session === s && WutKeyboard.target.kind === kind) return
  const live = () => s === active && !s.ended && sessions.has(s)
  WutKeyboard.open({ session: s, runtime: s.runtime, kind, live, caret,
    send: (command, ack) => live() ? s.control.send(command, ack) : false })
}

async function startSnapshot(s, key, options) {
  const requestId = requestUuid()
  const { origin, game, lease } = s
  const result = await post(origin, 'snapshot', key, { game, lease, requestId, ...options })
  if (s.ended) {
    post(origin, 'stop', result.stopKey, {}, true).catch(() => {})
    return
  }
  if (result.serverId !== origin || !result.sessionId || !result.stopKey) throw new Error('identity')
  Object.assign(s, { snapshot: true, controlSync: result.controlSync === true, serverId: origin, stopKey: result.stopKey, sessionId: result.sessionId,
    inputLeaseMs: result.inputLeaseMs === 15000 ? 15000 : 0,
    video: document.createElement('canvas'), fps: '—', size: '—' })
  const canvas = s.video
  const ctx = canvas.getContext('2d', { alpha: false })
  const prefs = s.preferences
  Object.assign(prefs,{height:options.height,quality:options.quality,seconds:1,delivery:'hybrid',interaction:true})
  let timer, hash, drawing = false, dirty = true, next = 0, failed = 0
  const startedAt = performance.now()
  let pictures = 0, still = 0, revision = 0, last = -Infinity, checked = -Infinity
  let activeUntil = -Infinity, explicit = false
  s.mediaBytes = s.unchanged = 0
  const hidden = () => document.hidden || (sessions.has(s) && (!active || s.tile.hidden))
  let paused = hidden(), primary = primaryScreen()===s
  function interval() {
    if (prefs.delivery==='interval') return prefs.seconds*1000
    if (primaryScreen()!==s) return 4000
    if (performance.now()<activeUntil && s.snapshotV2) return 200
    return still>=3 ? 3000 : 1000
  }
  // One request and at most one pending intent per session. A keep-alive
  // never asks the Host for an image, even if the byte debt spans minutes.
  function due() {
    if (hidden() || !explicit && (prefs.freeze || !dirty && ['manual','input'].includes(prefs.delivery))) return Infinity
    return Math.max(next,dirty ? last+(s.snapshotV2 ? 100 : 195) : last+interval())
  }
  function schedule() {
    if (drawing || s.ended) return
    clearTimeout(timer)
    const time = failed ? performance.now()+Math.min(4000,failed*500) : Math.min(due(),checked+20000)
    timer = setTimeout(draw,Math.max(0,Math.ceil(time-performance.now())))
  }
  async function draw() {
    if (drawing || s.ended) return
    drawing = true
    const at = performance.now(), version = revision
    const metadataOnly = due()>at
    const forced = explicit
    try {
      const limit = mediaLimit(s)
      const body = {sessionId:s.sessionId}
      if (metadataOnly) body.metadataOnly = true
      else {
        last = at
        if (!explicit) body.known = hash
        if (s.snapshotV2) body.capture = {height:prefs.height,quality:prefs.quality,
          fps:dirty ? 10 : Math.max(1,Math.min(10,Math.ceil(1000/interval())))}
        dirty = explicit = false
      }
      checked = at
      const response = await post(origin,'frame',s.stopKey,body)
      if (!metadataOnly && response) {
        const blob = await response.blob()
        // Pay for every completed media body, even a stale frame superseded
        // by input, visibility or a change of quality during transmission.
        s.mediaBytes += blob.size
        if (Number.isFinite(limit)) next = Math.max(next,at)+Math.ceil(blob.size*8/limit)
        if (s.ended || version!==revision || hidden()) return
        if (blob.size>12*1024*1024 || !/^image\/(jpeg|webp)$/.test(blob.type)) throw new Error('frame')
        const capture = response.headers.get('X-Wut-Capture-Ms')
        s.captureMs = capture!=null && /^\d{1,6}$/.test(capture) ? Number(capture) : undefined
        const decode = performance.now()
        const bitmap = await createImageBitmap(blob)
        try {
          if (s.ended || version!==revision || hidden()) return
          if (canvas.width!==bitmap.width || canvas.height!==bitmap.height) {
            canvas.width = bitmap.width
            canvas.height = bitmap.height
          }
          ctx.drawImage(bitmap,0,0)
          hash = response.headers.get('X-Wut-Frame')
          s.decodeMs = Math.round(performance.now()-decode)
          pictures++
          still = 0
          s.size = bitmap.width+'×'+bitmap.height
        } finally { bitmap.close() }
      } else if (!metadataOnly && version===revision) {
        still++
        s.unchanged++
      }
      const elapsed = performance.now()-startedAt
      if (elapsed>=1000) {
        s.fps = (pictures*1000/elapsed).toFixed(2)
        s.kbps = Math.round(s.mediaBytes*8/elapsed)
      }
      failed = 0
      s.reconnecting = false
    } catch (error) {
      if (['401','403','409','410'].includes(error.message)) return stop(s,explain(error))
      if (!metadataOnly && version===revision) { dirty = true; explicit = forced }
      if (!failed) s.control?.interrupt()
      failed++
      s.reconnecting = true
    } finally {
      drawing = false
      if (!s.ended) {
        schedule()
        if (sessions.has(s)) refresh(s)
      }
    }
  }
  s.frames = {
    visibility() {
      const now = hidden(), focused = primaryScreen()===s
      if (paused===now && primary===focused) return
      primary = focused
      if (paused!==now) {
        paused = now
        revision++
        still = 0
        explicit = false
        dirty = !paused && !prefs.freeze && prefs.delivery!=='manual'
      }
      schedule()
    },
    configure() {
      revision++
      still = 0
      explicit = false
      dirty = !prefs.freeze && !['manual','input'].includes(prefs.delivery)
      schedule()
    },
    dirty(manual=false) {
      if (s.ended || hidden()) return
      if (!manual && (prefs.freeze || prefs.delivery==='manual' ||
          prefs.delivery!=='input' && !prefs.interaction)) return
      revision++
      dirty = true
      explicit ||= manual
      activeUntil = performance.now()+2000
      schedule()
    },
    close() { clearTimeout(timer) }
  }
  await draw()
}
