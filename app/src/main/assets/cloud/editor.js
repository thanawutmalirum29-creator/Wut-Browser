// DOM editing only. This file also runs inside Android website tabs, without
// any native interface, filesystem, network or clipboard permission.
;(() => {
  'use strict'
  if (window.WutEditor) return
  const original = new WeakMap()
  const ranges = new WeakMap()
  const secrets = new WeakSet()
  let manual, nativeDefault = false
  function field(el) {
    if (!el || el.hasAttribute?.('data-wut-proxy') || el.disabled || el.readOnly || el.closest?.('[inert]')) return
    if (el.isContentEditable) {
      while (el.parentElement?.isContentEditable) el = el.parentElement
      return el
    }
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement &&
        /^(text|number|password|url|email|tel|search)$/.test(el.type))) return el
  }
  function current() {
    let el = document.activeElement
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
    return field(el)
  }
  function restoreMode(el) {
    if (!el || !original.has(el)) return
    if (original.get(el) == null) el.removeAttribute('inputmode')
    else el.setAttribute('inputmode', original.get(el))
    if ('virtualKeyboardPolicy' in el) el.virtualKeyboardPolicy = 'auto'
    original.delete(el)
  }
  // Website tabs can use Android's normal focus path. Do not blur, refocus or
  // synthesize a click when changing preferences or scrolling past a field.
  function preferSystem(enabled) {
    nativeDefault = enabled === true
    const el = current()
    if (nativeDefault) restoreMode(el)
    else suppress(el)
  }
  function suppress(el) {
    if (!el || el === manual) return
    if (nativeDefault) return restoreMode(el)
    sensitive(el)
    if (el.inputMode !== 'none' || !original.has(el)) original.set(el, el.getAttribute('inputmode'))
    el.inputMode = 'none'
    if ('virtualKeyboardPolicy' in el) el.virtualKeyboardPolicy = 'manual'
  }
  function sensitive(el) {
    // A site's "show password" button may change the type to text while
    // editing. Keep treating the same field as private, even after a refocus.
    if (el.type === 'password' || /(?:^|\s)(?:one-time-code|current-password|new-password|cc-\S+)(?:\s|$)/i.test(el.getAttribute('autocomplete'))) secrets.add(el)
    return secrets.has(el)
  }
  function kind(el = current()) {
    if (!el) return ''
    if (sensitive(el)) return original.get(el) === 'numeric' ? 'pin' : 'password'
    return el.type === 'number' || /^(numeric|decimal)$/.test(original.get(el)) ? 'number' : 'text'
  }
  function system(enabled) {
    const el = current()
    const last = manual
    manual = enabled && el
    if (last) suppress(last)
    if (manual) {
      if (original.get(el) == null) el.removeAttribute('inputmode')
      else el.setAttribute('inputmode', original.get(el))
      if ('virtualKeyboardPolicy' in el) el.virtualKeyboardPolicy = 'auto'
      el.blur()
      el.focus({ preventScroll: true })
      navigator.virtualKeyboard?.show?.()
    }
  }
  function install() {
    for (const name of ['pointerdown', 'touchstart', 'focus']) {
      document.addEventListener(name, event => {
        const el = field(event.composedPath()[0])
        if (manual && manual !== el) system(false)
        suppress(el)
      }, { capture: true, passive: true })
    }
  }
  function selection(el) {
    if (sensitive(el)) return ''
    if (el.isContentEditable) {
      const sel = getSelection()
      return sel && el.contains(sel.anchorNode) && el.contains(sel.focusNode) ? sel.toString() : ''
    }
    const [from, to] = range(el)
    return el.value.slice(from, to)
  }
  function range(el) {
    if (el.selectionStart != null) return [el.selectionStart, el.selectionEnd]
    const saved = ranges.get(el)
    return saved?.value === el.value ? saved.pos : [el.value.length, el.value.length]
  }
  function position(el, from, to = from, backward = false) {
    if (el.selectionStart == null) ranges.set(el, { value: el.value, pos: [from, to], backward })
    else el.setSelectionRange(from, to, backward ? 'backward' : 'forward')
  }
  // A local, bounded window around the selection. Only offsets may leave
  // the host, and secret fields never expose even their length.
  function preview(el = current(), offsetsOnly = false) {
    if (!el || el !== current()) return null
    if (sensitive(el)) return { masked: true }
    let text, start, end
    if (el.isContentEditable) {
      const sel = getSelection()
      if (!sel?.rangeCount || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return null
      const selected = sel.getRangeAt(0), before = document.createRange()
      before.selectNodeContents(el)
      before.setEnd(selected.startContainer, selected.startOffset)
      start = before.toString().length
      end = start + selected.toString().length
      text = el.textContent
    } else {
      text = el.value
      ;[start, end] = range(el)
    }
    if (offsetsOnly) return { length: text.length, start, end }
    let from = Math.max(0, end - 384)
    if (from && /[\uDC00-\uDFFF]/.test(text[from])) from--
    const value = text.slice(from, end + 128)
    return { value, start: Math.max(0, start - from), end: end - from }
  }
  // Step over a whole surrogate pair. Thai combining marks remain editable
  // individually with Backspace, as on the Kedmanee physical keyboard.
  function step(str, index, dir) {
    const left = dir < 0 ? index - 2 : index
    const size = left >= 0 && str.codePointAt(left) > 65535 ? 2 : 1
    return Math.max(0, Math.min(str.length, index + dir * size))
  }
  function edit(command, el = current()) {
    if (!el || el !== current() || !field(el)) return false
    const { op, text, key, ctrl, alt, shift } = command
    const rich = el.isContentEditable
    if (op === 'copy') return selection(el)
    if (op === 'cut' && (!text || text !== selection(el))) return false
    if (op === 'all') {
      if (rich) getSelection().selectAllChildren(el)
      else { el.select(); position(el, 0, el.value.length) }
      return true
    }
    if (op === 'key') {
      const init = { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key,
        ctrlKey: !!ctrl, altKey: !!alt, shiftKey: !!shift, bubbles: true, cancelable: true, composed: true }
      const ok = el.dispatchEvent(new KeyboardEvent('keydown', init))
      try {
        if (!ok || current() !== el) return true
        if (ctrl && key.toLowerCase() === 'a') return edit({ op: 'all' }, el)
        if (ctrl || alt) return true
        if (key === 'Enter') {
          if (el instanceof HTMLInputElement) el.form?.requestSubmit()
          else if (rich) document.execCommand('insertLineBreak')
          else return edit({ op: 'insert', text: '\n' }, el)
        } else if (key === 'Backspace') return edit({ op: 'delete' }, el)
        else if (/^Arrow(Left|Right|Up|Down)$/.test(key)) {
          const dir = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
          if (rich) getSelection().modify(shift ? 'extend' : 'move', dir < 0 ? 'backward' : 'forward',
            /Up|Down/.test(key) ? 'line' : 'character')
          else {
            const [from, to] = range(el)
            const backward = el.selectionStart == null ? ranges.get(el)?.backward : el.selectionDirection === 'backward'
            const anchor = backward ? to : from
            const point = step(el.value, backward ? from : to, dir)
            if (shift) position(el, Math.min(anchor, point), Math.max(anchor, point), point < anchor)
            else position(el, from === to ? point : dir < 0 ? from : to)
          }
        } else if (key === 'Tab') {
          const list = [...document.querySelectorAll('input, textarea, [contenteditable], button, a[href], select')]
            .filter(item => !item.disabled && item.tabIndex >= 0 && item.getClientRects().length)
          list[list.indexOf(el) + (shift ? -1 : 1)]?.focus({ preventScroll: true })
        }
        return true
      } finally { el.dispatchEvent(new KeyboardEvent('keyup', init)) }
    }
    const remove = op === 'delete' || op === 'cut'
    if (!remove && (op !== 'insert' || typeof text !== 'string')) return false
    const inputType = remove ? (op === 'cut' ? 'deleteByCut' : 'deleteContentBackward') : 'insertText'
    const init = { inputType, data: remove ? null : text, bubbles: true, composed: true }
    if (!el.dispatchEvent(new InputEvent('beforeinput', { ...init, cancelable: true })) || current() !== el) return false
    if (op === 'cut' && text !== selection(el)) return false
    if (rich) {
      const sel = getSelection()
      if (!el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return false
      return document.execCommand(remove ? 'delete' : 'insertText', false, remove ? '' : text)
    }
    const value = el.value
    let [from, to] = range(el)
    if (op === 'delete' && from === to) from = step(value, from, -1)
    const data = remove ? '' : el instanceof HTMLInputElement ? text.replace(/[\r\n]/g, '') : text.replace(/\r\n?/g, '\n')
    const next = value.slice(0, from) + data + value.slice(to)
    if (el.maxLength >= 0 && next.length > el.maxLength && !remove) return false
    if (el.type === 'number' && next && !/^-?(?:\d+|\d*\.\d+)(?:[Ee][+-]?\d+)?$/.test(next)) return false
    if (next !== value) {
      const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, next)
      position(el, from + data.length)
      el.dispatchEvent(new InputEvent('input', init))
    } else position(el, from + data.length)
    return true
  }
  window.WutEditor = { field, current, kind, edit, install, system, preferSystem, suppress, preview }
})()
