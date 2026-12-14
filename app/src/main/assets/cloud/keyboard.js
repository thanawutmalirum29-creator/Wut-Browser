// One local deck for the entire document, including all remote tiles.
// No request, font, stored history or clipboard polling.
;(() => {
  'use strict'
  if (window.WutKeyboard) return
  const dom = window.WutEditor
  // The launcher controls its own fields even on computers with a physical
  // keyboard. Remote input stays bound to the selected receiver or native tab.
  const localFields = !!document.getElementById('app') || navigator.maxTouchPoints > 0 ||
    matchMedia('(pointer:coarse)').matches || location.hostname === 'wut-cloud.invalid'
  const layouts = {
    en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    th: ['ๅ/-ภถุึคตจขช', 'ๆไำพะัีรนยบลฃ', 'ฟหกดเ้่าสวง', 'ผปแอิืทมใฝ'],
    upper: ['+๑๒๓๔ู฿๕๖๗๘๙', '๐"ฎฑธํ๊ณฯญฐ,ฅ', 'ฤฆฏโฌ็๋ษศซ.', '()ฉฮฺ์?ฒฬฦ'],
    num: ['1234567890', '@#฿%&-+()', '!?"\':;_/,'],
    sym: ['~' + String.fromCharCode(96) + '|•√π÷×∆', '$€£¥^°={}\\', '[]<>*©®…']
  }
  const icons = {
    Copy: 'M9 9H21V21H9Z M5 15H3V3H15V5',
    Cut: 'M9 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 9l12 11M8 15L20 4',
    Paste: 'M9 5H5V21H19V5H15M9 3H15V7H9ZM9 12H15M9 16H13',
    'Select all': 'M3 7V3H7M17 3H21V7M3 17V21H7M17 21H21V17M7 7H17V17H7Z',
    Shift: 'M3 13L12 4L21 13H16V20H8V13Z',
    Backspace: 'M2 12L8 5H22V19H8ZM11 9L17 15M17 9L11 15',
    Enter: 'M20 5V14H4M9 9L4 14L9 19',
    ArrowLeft: 'M15 5L8 12L15 19', ArrowRight: 'M9 5L16 12L9 19',
    ArrowUp: 'M5 15L12 8L19 15', ArrowDown: 'M5 9L12 16L19 9',
    Hide: 'M5 9L12 16L19 9',
    'Collapse keyboard': 'M5 5L12 12L19 5M5 12L12 19L19 12',
    'Expand keyboard': 'M5 19L12 12L19 19M5 12L12 5L19 12',
    Language: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M2 12H22M12 2Q4 12 12 22Q20 12 12 2',
    'System keyboard': 'M2 5H22V19H2ZM6 9H7M11 9H12M16 9H17M6 12H7M11 12H12M16 12H17M8 16H16'
  }
  const styles = [
    ':host{all:initial;position:fixed;z-index:2147483647;left:0;right:0;bottom:0;display:block;color-scheme:light dark;direction:ltr}',
    ':host([hidden]){display:none!important}',
    '.preview{box-sizing:border-box;display:block;max-width:800px;margin:0 auto;padding:3px 10px;white-space:pre;overflow:hidden;color:var(--ink);background:var(--key);border-radius:6px;line-height:1.35em;height:1.8em;unicode-bidi:plaintext}.preview mark{background:var(--accent);color:white;border-right:2px solid var(--accent)}.preview.pending{box-shadow:inset 3px 0 var(--accent)}',
    '.deck{--bg:#e6e8f1;--key:#fff;--ink:#1e2031;--tool:#d3d7eb;--accent:#5944bf;--gap:clamp(2px,.7vw,6px);font:500 16px/1.15 system-ui,sans-serif;background:var(--bg);color:var(--ink);box-shadow:0 -3px 16px #080b1d24;padding:5px max(3px,env(safe-area-inset-right)) max(6px,env(safe-area-inset-bottom)) max(3px,env(safe-area-inset-left));touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}',
    '@media(prefers-color-scheme:dark){.deck{--bg:#171929;--key:#32364d;--ink:#f4f3ff;--tool:#272a40;--accent:#6c57d5}}',
    '.row{display:flex;gap:var(--gap);margin:0 auto;max-width:800px;height:clamp(32px,7.25vh,55px);height:clamp(32px,7.25dvh,55px)}',
    '.row+.row{margin-top:var(--gap)}.bar{height:clamp(32px,5.5dvh,44px)}',
    '.reader{align-items:center}.reader .preview{flex:1;min-width:0}.reader button{flex:none;width:44px;height:100%}',
    'button{min-width:0;flex:1;padding:0;border:0;background:var(--key);color:var(--ink);border-radius:clamp(5px,1.8vw,11px);font:inherit;font-size:clamp(16px,4.8vw,22px);-webkit-tap-highlight-color:transparent;touch-action:none}',
    'button.tool{background:var(--tool);font-size:clamp(12px,3.4vw,16px);font-weight:600}.bar button{background:transparent}',
    'button:active,button.on,button.enter{background:var(--accent);color:white}button:disabled{opacity:.38}button.lock{box-shadow:inset 0 -4px #77ecd0}',
    'svg{display:block;margin:auto;width:21px;height:21px;max-width:80%;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linejoin:round;stroke-linecap:round}',
    '.bar+.row{margin-top:4px}.space{flex:4}.wide{flex:1.45}.info{position:absolute;bottom:100%;left:0;right:0;padding:6px 10px;text-align:center;background:var(--bg);font-size:14px}.info:empty{display:none}',
    '.proxy{position:fixed;bottom:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;padding:0;border:0}.back{position:fixed;right:4px;top:4px;padding:9px 14px;background:#5747c5;color:white;font:600 14px system-ui}',
    '[hidden]{display:none!important}@media(max-height:500px){.row{height:clamp(25px,8dvh,38px)}.deck{--gap:2px;padding-top:2px}button{font-size:17px}svg{height:18px}}',
    '@media(max-height:290px){.row{height:calc((100dvh - 48px)/7)}.deck{padding-bottom:2px}.preview,button,button.tool{font-size:12px}svg{height:min(14px,10dvh)}}'
  ].join('')
  let host, root, deck, info, preview, proxy, back, owner, native = false, composing = false
  let lang = /^th/i.test(document.documentElement.lang || navigator.language) ? 'th' : 'en'
  let mode = lang, shift = 0, ctrl = false, alt = false, lastShift = 0
  let repeat, notification, wasSmall = false, baseline = 0, compact = false
  const thai = () => document.documentElement.lang === 'th'
  const secret = target => target.masked || ['password','pin'].includes(target.kind)
  const titles = {
    Copy:'คัดลอก', Cut:'ตัด', Paste:'วาง', 'Select all':'เลือกทั้งหมด', 'System keyboard':'แป้นพิมพ์ระบบ',
    ArrowLeft:'เลื่อนซ้าย', ArrowRight:'เลื่อนขวา', ArrowUp:'เลื่อนขึ้น', ArrowDown:'เลื่อนลง',
    Language:'เปลี่ยนภาษา', Numbers:'ตัวเลข', Symbols:'สัญลักษณ์', Enter:'ตกลง', Backspace:'ลบ', Hide:'ซ่อน',
    'Collapse keyboard':'ย่อแป้นพิมพ์', 'Expand keyboard':'ขยายแป้นพิมพ์'
  }
  const stop = () => { clearTimeout(repeat); repeat = null }
  function notify() {
    if (!owner) return
    info.textContent = thai() ? 'ทำรายการไม่ได้ ตรวจการเลือกข้อความและสิทธิ์ของอุปกรณ์' : 'Could not edit. Check selection or device permission.'
    clearTimeout(notification)
    notification = setTimeout(() => { info.textContent = '' }, 3000)
  }
  function init() {
    lang = thai() ? 'th' : 'en'
    host = document.createElement('wut-keyboard')
    host.hidden = true
    root = host.attachShadow({ mode: 'open' })
    if ('adoptedStyleSheets' in root && CSSStyleSheet.prototype.replaceSync) {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(styles)
      root.adoptedStyleSheets = [sheet]
    } else {
      const style = document.createElement('style')
      style.textContent = styles
      root.append(style)
    }
    deck = document.createElement('div')
    deck.className = 'deck'
    deck.setAttribute('role', 'group')
    deck.setAttribute('aria-label', 'Wut keyboard')
    info = document.createElement('div')
    info.className = 'info'
    info.setAttribute('role', 'status')
    preview = document.createElement('div')
    preview.className = 'preview'
    preview.setAttribute('role', 'status')
    preview.setAttribute('aria-live', 'off')
    back = document.createElement('button')
    back.className = 'back'
    back.type = 'button'
    back.textContent = 'Wut ⌨'
    back.onpointerdown = event => event.preventDefault()
    back.onpointerup = () => returnToDeck()
    back.onclick = event => { if (!event.detail) returnToDeck() }
    back.addEventListener('touchend', event => event.preventDefault(), { passive: false })
    root.append(deck, back)
    document.documentElement.append(host)
    new ResizeObserver(place).observe(host)
    deck.oncontextmenu = event => event.preventDefault()
    deck.addEventListener('pointerdown', event => event.preventDefault())
    // iOS can omit click after pointerdown.preventDefault(). Consume touch
    // once on pointerup and suppress the delayed compatibility mouse event.
    deck.addEventListener('touchend', event => event.preventDefault(), { passive: false })
    for (const name of ['pointerup','pointercancel','lostpointercapture']) root.addEventListener(name, stop, true)
  }
  // Keep compositions local to one activation. A late event from a hidden
  // IME must never deliver its last word to a different tab.
  function systemInput(target) {
    const input = document.createElement(secret(target) ? 'input' : 'textarea')
    if (secret(target)) input.type = 'password'
    input.className = 'proxy'
    input.dataset.wutProxy = ''
    input.setAttribute('autocomplete', 'off')
    input.setAttribute('autocorrect', 'off')
    input.spellcheck = false
    input.autocapitalize = 'off'
    input.setAttribute('aria-label', 'Wut system input')
    input.tabIndex = -1
    input.inputMode = ['number','pin'].includes(target.kind) ? 'numeric' : 'text'
    const active = () => native && input === proxy && valid(target)
    input.onblur = () => { if (active()) returnToDeck() }
    input.oncompositionstart = () => { if (active()) composing = true }
    input.oncompositionend = () => {
      if (!active()) return
      composing = false
      // Some IMEs emit a final input after compositionend, others omit it.
      setTimeout(() => { if (active() && !composing) flush() }, 0)
    }
    input.oninput = e => { if (active() && !composing && !e.isComposing) flush() }
    input.onbeforeinput = e => {
      if (!active() || composing || e.isComposing) return
      if (e.inputType === 'deleteContentBackward' || /insert(LineBreak|Paragraph)/.test(e.inputType)) {
        e.preventDefault()
        run({ op: 'key', key: e.inputType === 'deleteContentBackward' ? 'Backspace' : 'Enter' })
      }
    }
    input.onkeydown = e => {
      if (!active() || composing || e.isComposing || !['Enter','Backspace','ArrowLeft','ArrowRight','Tab'].includes(e.key)) return
      e.preventDefault()
      run({ op: 'key', key: e.key })
    }
    return input
  }
  function clearInput() {
    if (!proxy) return
    proxy.value = ''
    proxy.remove()
    proxy = null
    composing = false
  }
  function flush() {
    if (!native) return
    const text = proxy.value
    proxy.value = ''
    if (text) run({ op: 'insert', text })
  }
  function hide() {
    stop()
    if (!owner) return false
    const old = owner
    owner = null
    host.hidden = true
    preview.replaceChildren()
    old.pending = []
    old.model = null
    place()
    if (native) window.WutIme?.postMessage('hide')
    native = composing = false
    clearInput()
    if (old.el) dom.system(false)
    info.textContent = ''
    return true
  }
  function open(next) {
    if (native && next.el && next.el === owner?.el) return
    hide()
    if (!host) init()
    owner = next
    owner.pending = []
    owner.model = reconcile(null, next.caret)
    owner.masked = !!next.caret?.masked
    compact = false
    const parent = next.el?.closest('dialog[open]') || document.documentElement
    if (host.parentNode !== parent) parent.append(host)
    shift = lastShift = 0
    ctrl = alt = false
    mode = ['number','pin'].includes(owner.kind) ? 'num' : lang
    deck.hidden = host.hidden = false
    back.hidden = true
    render()
    refresh(next)
  }
  function manual() {
    stop()
    baseline = visualHeight()
    wasSmall = composing = false
    deck.hidden = native = true
    back.hidden = false
    if (owner.el) dom.system(true)
    else {
      proxy = systemInput(owner)
      root.append(proxy)
      proxy.focus({ preventScroll: true })
      navigator.virtualKeyboard?.show?.()
    }
    if (native) window.WutIme?.postMessage('show')
  }
  function returnToDeck() {
    if (!native || !owner) return
    if (proxy && !composing) flush()
    native = false
    const old = owner
    if (old.el) {
      dom.system(false)
      old.el.blur()
      old.el.focus({ preventScroll: true })
    } else clearInput()
    window.WutIme?.postMessage('hide')
    navigator.virtualKeyboard?.hide?.()
    if (owner === old) { back.hidden = true; deck.hidden = false; refresh(old) }
  }
  function visualHeight() { return window.visualViewport?.height || innerHeight }
  function resize() {
    if (!native) { place(); return }
    if (baseline - visualHeight() > 90) wasSmall = true
    if (wasSmall && baseline - visualHeight() < 50) returnToDeck()
  }
  window.visualViewport?.addEventListener('resize', resize)
  window.addEventListener('resize', resize)
  window.addEventListener('pagehide', hide)
  window.addEventListener('blur', stop)
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide() })
  const valid = target => target && target === owner && (!target.el || target.el === dom.current()) && (target.live?.() ?? true)
  function run(command, target = owner) {
    // A permission prompt may outlast later keystrokes. Reserve its position
    // locally and always check the same target again before dispatch.
    if (target?.clipboard) return target.clipboard.then(() => dispatch(command, target))
    return dispatch(command, target)
  }
  async function dispatch(command, target) {
    if (!valid(target)) return
    if (secret(target) && (command.op === 'copy' || command.op === 'cut')) return false
    const item = { command }
    if (!target.el && !target.read && target.model && !secret(target) && target.pending.length < 128) {
      target.pending.push(item)
      refresh(target)
    }
    try {
      const result = await target.send(command, caret => {
        item.caret = caret
        if (caret?.masked && valid(target)) mask(target)
      })
      item.ok = result !== false
      if (result === false && valid(target)) notify()
      return result
    } catch { if (valid(target)) notify() }
    finally {
      if (valid(target)) {
        item.done = true
        while (target.pending[0]?.done) {
          const ack = target.pending.shift()
          target.model = reconcile(ack.ok ? predict(target.model, ack.command) : null, ack.caret)
        }
        if (!target.pending.length && !target.model && item.caret) target.model = reconcile(null, item.caret)
        refresh(target)
        if (command.key === 'Enter' && (target.el || target.read)) setTimeout(() => refresh(target), 200)
      }
    }
  }
  async function clip(action) {
    const target = owner
    if (!valid(target)) return
    const earlier = target.clipboard
    let unlock
    const current = target.clipboard = new Promise(resolve => { unlock = resolve })
    try {
      if (action === 'Paste') {
        const [text] = await Promise.all([window.wutNativeClip ? window.wutNativeClip('read') : navigator.clipboard.readText(), earlier])
        if (text && valid(target)) await dispatch({ op: 'insert', text }, target)
        return
      }
      if (secret(target)) return
      const selected = Promise.resolve(earlier).then(() => dispatch({ op: 'copy' }, target))
      const checked = async () => {
        const text = await selected
        if (!valid(target) || typeof text !== 'string' || !text) throw new Error('selection')
        return text
      }
      // Safari requires write() during this exact user gesture, before the
      // asynchronous remote selection has arrived.
      if (window.wutNativeClip) await window.wutNativeClip('write', await checked())
      else if (window.ClipboardItem && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': checked().then(value => new Blob([value], { type: 'text/plain' }))
        })])
      } else await navigator.clipboard.writeText(await checked())
      if (action === 'Cut' && valid(target)) await dispatch({ op: 'cut', text: await checked() }, target)
    } catch { if (valid(target)) notify() }
    finally {
      if (earlier) await earlier
      if (current === target.clipboard) delete target.clipboard
      unlock()
    }
  }
  function press(key, letter = false) {
    // Only ASCII keys use the host's Canvas key-event fallback. Keep each
    // edit and its acknowledgement distinct while omitting unused fields.
    const cmd = letter && ((!ctrl && !alt) || !/^[a-zA-Z0-9]$/.test(key))
      ? { op: 'insert', text: key, ...(/^[a-zA-Z0-9 ]$/.test(key) && { typed: true }) }
      : { op: 'key', key, ...(ctrl && { ctrl }), ...(alt && { alt }), ...(shift && { shift: true }) }
    const sent = run(cmd)
    if (shift === 1 || ctrl || alt) {
      if (shift === 1) shift = 0
      ctrl = alt = false
      render()
    }
    return sent
  }
  // Acknowledgments carry selection offsets, never the host's field value.
  // Mirror only edits made here from a known empty field, discard on mismatch.
  function reconcile(previous, caret) {
    if (caret?.masked) return { masked: true }
    if (!caret || ![caret.length, caret.start, caret.end].every(Number.isSafeInteger) ||
        caret.start < 0 || caret.end < caret.start || caret.end > caret.length || caret.length > 4096) return null
    const value = caret.length === 0 ? '' : previous?.value
    return value?.length === caret.length ? { value, start: caret.start, end: caret.end } : null
  }
  function predict(model, { op, text, key, ctrl, alt, shift }) {
    if (!model || model.masked || ctrl || alt) return model
    if (key === 'Tab' || key === 'Enter') return null
    const { value } = model
    let { start, end } = model
    if (op === 'all') return { value, start: 0, end: value.length }
    if (op === 'insert' || op === 'cut' || key === 'Backspace') {
      if (key === 'Backspace' && start === end && start) start -= value.codePointAt(start - 2) > 65535 ? 2 : 1
      const data = op === 'insert' ? text : ''
      const next = value.slice(0, start) + data + value.slice(end)
      return next.length > 4096 ? null : { value: next, start: start + data.length, end: start + data.length }
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const left = key === 'ArrowLeft'
      if (shift || start === end) {
        if (left && start) start -= value.codePointAt(start - 2) > 65535 ? 2 : 1
        if (!left && end < value.length) end += value.codePointAt(end) > 65535 ? 2 : 1
      }
      if (!shift) start = end = left ? start : end
    }
    return { value, start, end }
  }
  function mask(target) {
    target.masked = true
    target.model = null
    target.pending.length = 0
    if (!preview.childElementCount && preview.textContent === '••••••') return
    preview.textContent = '••••••'
    for (const key of deck.querySelectorAll('[aria-label="Copy"],[aria-label="Cut"]')) key.disabled = true
  }
  async function refresh(target) {
    if (!valid(target) || native) return
    const ticket = target.previewTicket = (target.previewTicket || 0) + 1
    let data
    try {
      if (secret(target)) data = { masked: true }
      else if (target.el) data = dom.preview(target.el)
      else if (target.read) data = await target.read()
      else data = target.pending.reduce((state, item) => predict(state, item.command), target.model)
    } catch { /* No access to the current field. */ }
    if (!valid(target) || native || ticket !== target.previewTicket) return
    preview.classList.toggle('pending', target.pending.length > 0)
    if (secret(target) || data?.masked) mask(target)
    else if (typeof data?.value !== 'string') {
      preview.textContent = thai() ? 'ไม่สามารถอ่านตัวอย่างข้อความได้' : 'Input preview unavailable'
    } else {
      const value = data.value.replace(/[\r\n]/g, '↵')
      // A single edit often fires input and selectionchange and then an
      // acknowledgement. Skip a second DOM rebuild and forced layout.
      if (preview.firstElementChild && preview.firstChild.length === data.start &&
          preview.firstElementChild.textContent.length === data.end - data.start &&
          preview.textContent === value) return
      const mark = document.createElement('mark')
      mark.textContent = value.slice(data.start, data.end)
      preview.replaceChildren(value.slice(0, data.start), mark, value.slice(data.end))
      const x = mark.getBoundingClientRect().right - preview.getBoundingClientRect().left
      if (x < 8 || x > preview.clientWidth - 10) preview.scrollLeft += x - preview.clientWidth * .7
    }
  }
  for (const event of ['input', 'selectionchange', 'keyup']) {
    document.addEventListener(event, () => { if (owner?.el) refresh(owner) }, true)
  }
  function place() {
    if (!host) return
    const height = owner && !native ? host.offsetHeight : 0
    window.dispatchEvent(new CustomEvent('wut-keyboard-height', { detail: height }))
    window.WutDeck?.postMessage(String(height))
  }
  function render() {
    stop()
    deck.textContent = ''
    deck.append(info)
    let row
    const line = (bar = false) => {
      row = document.createElement('div')
      row.className = bar ? 'row bar' : 'row'
      deck.append(row)
    }
    function button(label, fn, css = 'tool', display = label) {
      const b = document.createElement('button')
      b.type = 'button'
      b.tabIndex = -1
      b.className = css
      b.setAttribute('aria-label', label)
      b.title = thai() ? titles[label] || label : label
      if (icons[label]) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        svg.setAttribute('viewBox','0 0 24 24')
        const path = document.createElementNS(svg.namespaceURI,'path')
        path.setAttribute('d',icons[label])
        svg.append(path)
        b.append(svg)
      } else b.textContent = display
      const repeatable = ['Backspace','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(label)
      b.onpointerup = event => {
        if (event.isTrusted && event.button === 0 && !b.disabled && !repeatable) fn()
      }
      b.onclick = event => { if (event.isTrusted && !event.detail) fn() }
      if (repeatable) {
        b.onpointerdown = event => {
          if (!event.isTrusted || event.button !== 0 || b.disabled) return
          stop()
          b.setPointerCapture(event.pointerId)
          const target = owner
          let pending = 0
          const tick = () => {
            if (!valid(target) || !b.isConnected || native) return
            // A congested link must not leave seconds of auto-repeat in the
            // input queue after release. Explicit taps are always dispatched.
            if (pending < 2) {
              pending++
              const command = repeat ? { op: 'key', key: label } : null
              Promise.resolve(command ? run(command, target) : fn()).finally(() => pending--)
            }
            if (b.isConnected && valid(target)) repeat = setTimeout(tick, repeat ? 74 : 410)
          }
          tick()
        }
      }
      row.append(b)
      return b
    }
    line(true)
    row.classList.add('reader')
    row.append(preview)
    button(compact ? 'Expand keyboard' : 'Collapse keyboard', () => {
      compact = !compact
      render()
    }).setAttribute('aria-expanded', String(!compact))
    line(true)
    for (const name of ['Copy','Cut','Paste','Select all']) {
      const b = button(name, () => name === 'Select all' ? run({ op: 'all' }) : clip(name))
      b.disabled = (name === 'Copy' || name === 'Cut') && secret(owner)
    }
    button('ArrowLeft', () => press('ArrowLeft'))
    button('ArrowRight', () => press('ArrowRight'))
    button('System keyboard', manual)
    button('Hide', hide)
    if (compact) { place(); return }
    if (!owner.el && owner.runtime !== 'android') {
      line(true)
      button('Ctrl', () => { ctrl = !ctrl; render() }, ctrl ? 'tool on' : 'tool')
      button('Alt', () => { alt = !alt; render() }, alt ? 'tool on' : 'tool')
      button('Tab', () => press('Tab'))
      for (const k of ['ArrowUp','ArrowDown','Escape']) button(k, () => press(k), 'tool', k === 'Escape' ? 'Esc' : k)
    }
    const numbers = mode === 'num' || mode === 'sym'
    const rows = layouts[mode === 'th' && shift ? 'upper' : mode]
    rows.forEach((chars, i) => {
      line()
      if (i === rows.length - 1) {
        if (numbers) button('Symbols', () => { mode = mode === 'num' ? 'sym' : 'num'; render() }, 'tool wide', mode === 'num' ? '=\\<' : '123')
        else button('Shift', () => {
          const now = Date.now()
          shift = shift === 1 && now - lastShift < 450 ? 2 : shift ? 0 : 1
          lastShift = now
          render()
        }, 'tool wide' + (shift ? ' on' : '') + (shift === 2 ? ' lock' : '')).setAttribute('aria-pressed', String(!!shift))
      }
      for (const c of chars) {
        const key = mode === 'en' && shift ? c.toUpperCase() : c
        button(key, () => press(key, true), '', /\p{Mark}/u.test(key) ? '◌' + key : key)
      }
      if (i === rows.length - 1) button('Backspace', () => press('Backspace'), 'tool wide')
    })
    line()
    button('Numbers', () => { mode = numbers ? lang : 'num'; shift = 0; render() }, 'tool wide', numbers ? (lang === 'en' ? 'ABC' : 'กขค') : '?123')
    button('Language', () => { mode = lang = lang === 'en' ? 'th' : 'en'; shift = 0; render() })
    button(',', () => press(',', true), '')
    button('Space', () => press(' ', true), 'tool space', lang === 'en' ? 'English' : 'ไทย')
    button('.', () => press('.', true), '')
    button('Enter', () => press('Enter'), 'tool enter wide')
    place()
  }
  function local(el) {
    if (!el || !localFields || el === proxy || el === owner?.el) return
    open({ el, kind: dom.kind(el), send: cmd => dom.edit(cmd, el) })
  }
  if (localFields) dom.install()
  // Suppress automatic IME even for programmatic focus, but only cover the
  // page when the user actually activates a field (or its associated label).
  let tapped
  document.addEventListener('focusin', event => {
    const el = dom.field(event.composedPath()[0])
    if (el && (el === tapped || owner?.el)) local(el)
    tapped = null
  }, true)
  document.addEventListener('click', event => {
    if (event.isTrusted && !event.composedPath().includes(host)) {
      const el = dom.field(event.composedPath()[0])
      if (el && el === dom.current()) local(el)
    }
    tapped = null
  }, true)
  document.addEventListener('focusout', () => queueMicrotask(() => {
    if (owner?.el && dom.current() !== owner.el) hide()
  }), true)
  document.addEventListener('pointerdown', event => {
    if (event.composedPath().includes(host)) return
    const el = dom.field(event.composedPath()[0])
    tapped = el ?? dom.field(event.target.closest?.('label')?.control)
    if (!el || el !== owner?.el) hide()
    if (el && el === dom.current()) local(el)
  }, true)
  window.WutKeyboard = { open, hide, returnToDeck, get target() { return owner } }
})()
