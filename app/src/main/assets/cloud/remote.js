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
// Commands sent during a slow request retain their original order. An unknown
// outcome retries the same batch number; a rejected capability fails closed.
function controlLane(s) {
  const { origin, stopKey, sessionId } = s
  const queue = []
  let seq = 0, sending = false, closed = false, pendingKeep
  const keep = command => command.op === 'game' && command.type === 'keep'
  function close() {
    closed = true
    for (const item of queue.splice(0)) item.resolve(false)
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
      let answer, delay = 250
      while (!closed) {
        try {
          answer = await post(origin, 'control', stopKey, body)
          if (answer?.sessionId !== sessionId || answer?.seq !== seq || answer.results?.length !== items.length) close()
          break
        } catch (error) {
          if (/^4\d\d$/.test(error.message) && error.message !== '429') { close(); break }
          if (!s.ended && active === s) $('notice').textContent = t('Waiting for input confirmation…', 'กำลังรอยืนยันคำสั่ง…')
          await new Promise(resolve => setTimeout(resolve, delay))
          delay = Math.min(4000, delay * 2)
        }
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
    if (closed || s.ended || command.text?.length > 32768) return Promise.resolve(false)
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
  return { send, close }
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
  Object.assign(s, { snapshot: true, serverId: origin, stopKey: result.stopKey, sessionId: result.sessionId,
    inputLeaseMs: result.inputLeaseMs === 15000 ? 15000 : 0,
    video: document.createElement('canvas'), audio: false, sound: false, fps: '—', size: '—' })
  const canvas = s.video
  const ctx = canvas.getContext('2d', { alpha: false })
  let timer, hash, drawing = false, dirty = false, next = 0, failed = 0
  const startedAt = performance.now()
  let pictures = 0, received = 0, still = 0, revision = 0
  const hidden = () => document.hidden || (sessions.has(s) && (!active || s.tile.hidden))
  let paused = hidden()
  function schedule() {
    if (drawing || s.ended) return
    clearTimeout(timer)
    const wait = hidden() ? 20000 : dirty ? Math.max(0, next - performance.now())
      : active !== s ? 4000 : still >= 3 ? 3000 : 1000
    timer = setTimeout(draw, wait)
  }
  async function draw() {
    if (drawing || s.ended) return
    drawing = true
    dirty = false
    try {
      const version = revision
      const metadataOnly = hidden()
      const response = await post(origin, 'frame', s.stopKey, { sessionId: s.sessionId,
        ...(metadataOnly ? { metadataOnly: true, known: hash } : { known: hash }) })
      if (metadataOnly || version !== revision || hidden()) return
      if (s.ended) return
      if (response) {
        const blob = await response.blob()
        if (blob.size > 12 * 1024 * 1024 || !/^image\/(jpeg|webp)$/.test(blob.type)) throw new Error('frame')
        const bitmap = await createImageBitmap(blob)
        try {
          if (s.ended || version !== revision || hidden()) return
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            canvas.width = bitmap.width
            canvas.height = bitmap.height
          }
          ctx.drawImage(bitmap, 0, 0)
          hash = response.headers.get('X-Wut-Frame')
          received += blob.size
          pictures++
          still = 0
          s.size = bitmap.width + '×' + bitmap.height
        } finally { bitmap.close() }
      } else still++
      const elapsed = performance.now() - startedAt
      if (elapsed >= 1000) {
        s.fps = (pictures * 1000 / elapsed).toFixed(2)
        s.kbps = Math.round(received * 8 / elapsed)
      }
      failed = 0
      s.reconnecting = false
    } catch (error) {
      if (['401','403','409','410'].includes(error.message)) return stop(s, explain(error))
      failed++
      s.reconnecting = true
    } finally {
      drawing = false
      if (!s.ended) {
        next = performance.now() + 195
        if (failed) timer = setTimeout(draw, Math.min(4000, failed * 500))
        else schedule()
        if (sessions.has(s)) refresh(s)
      }
    }
  }
  s.frames = {
    visibility() {
      if (paused === hidden()) return
      paused = hidden()
      revision++
      next = still = 0
      dirty = !paused
      schedule()
    },
    dirty() {
      if (dirty || s.ended) return
      dirty = true
      schedule()
    },
    close() { clearTimeout(timer) }
  }
  await draw()
}
