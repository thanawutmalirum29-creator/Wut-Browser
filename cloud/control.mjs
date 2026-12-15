import { createHash } from 'node:crypto'

const button = /^(?:Arrow(?:Left|Up|Down|Right)|Tab|Escape|Enter|Backspace|[a-zA-Z0-9])$/
const point = n => Number.isFinite(n) && n >= 0 && n <= 1
function valid(c) {
  if (!c || typeof c !== 'object') return false
  if (c.op === 'insert' || c.op === 'cut') return typeof c.text === 'string' && c.text.length > 0 && c.text.length <= 32768
  if (c.op === 'copy' || c.op === 'all') return true
  if (c.op === 'key') return typeof c.key === 'string' && button.test(c.key) &&
    ['ctrl','alt','shift'].every(key => c[key] == null || typeof c[key] === 'boolean')
  if (c.op !== 'game') return false
  if (c.type === 'keep' || c.type === 'release') return true
  if (c.type === 'wheel') return point(c.x) && point(c.y) &&
    [c.dx, c.dy].every(v => Number.isFinite(v) && Math.abs(v) <= 4096)
  if (['down','move','up','tap','touchStart','touchMove','touchEnd','touchCancel'].includes(c.type)) return point(c.x) && point(c.y)
  return c.type === 'key' && typeof c.key === 'string' && /^(?:Arrow(?:Left|Up|Down|Right)|Key[A-Z]|Digit[0-9]|Space|Enter|Escape|ShiftLeft|Backspace)$/.test(c.key) && typeof c.down === 'boolean'
}

// Stop-and-wait batches are numbered per session, not per connection. Reserve
// the sequence synchronously, so even a timeout mid-edit cannot run it twice.
// Retain one response until the next batch. Never store input or log payloads.
export function orderedControl(sessionId, apply) {
  let last = 0, digest, answer, expiry, busy = false
  return async body => {
    // Retire an ambiguous request without ever sending its commands again.
    // Reserve a missing sequence before yielding so a delayed POST cannot run.
    if (body?.sync !== undefined) {
      const { sync } = body
      if (body.sessionId !== sessionId || !Number.isSafeInteger(sync) || sync < 1 ||
          Object.keys(body).some(k => k !== 'sessionId' && k !== 'sync')) return null
      if (sync === last + 1 && !busy) {
        clearTimeout(expiry)
        last = sync
        digest = answer = undefined
      }
      if (sync !== last) return null
      const prior = await answer
      if (sync !== last) return null
      if (!prior) return { sessionId, seq: sync }
      // No clipboard text in reconciliation responses.
      const results = prior.results.map(row => row?.text != null ? { ok: false } : row)
      return { sessionId, seq: sync, results }
    }
    const { seq, commands } = body ?? {}
    if (body?.sessionId !== sessionId || !Number.isSafeInteger(seq) || seq < 1 ||
        !Array.isArray(commands) || !commands.length || commands.length > 64 || !commands.every(valid)) return null
    const hash = createHash('sha256').update(JSON.stringify(commands)).digest('hex')
    if (seq === last) return digest === hash ? answer : null
    if (busy || seq !== last + 1) return null
    clearTimeout(expiry)
    busy = true
    last = seq
    digest = hash
    answer = (async () => {
      const results = []
      for (const command of commands) {
        try { results.push(await apply(command)) }
        catch { results.push({ ok: false }) }
      }
      // An explicit copy response is the only result containing user text.
      // Do not leave it in the replay window for an idle session.
      if (results.some(r => r?.text)) expiry = setTimeout(() => {
        for (const r of results) if (r?.text) { delete r.text; r.ok = false }
      }, 30000).unref()
      return { sessionId, seq, results }
    })().finally(() => { busy = false })
    return answer
  }
}

// Executes in the game page. Only field type and non-secret offsets cross on tap.
// A selection is retrieved solely for an explicit copy/cut request.
function inspect(read) {
  let el = document.activeElement
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  if (!el || el.disabled || el.readOnly) return {}
  const rich = el.isContentEditable
  if (!rich && el.tagName !== 'TEXTAREA' && !(el.tagName === 'INPUT' &&
      /^(text|number|password|url|email|tel|search)$/.test(el.type))) return {}
  if (el.type === 'password' || /(?:^|\s)(?:one-time-code|current-password|new-password|cc-\S+)(?:\s|$)/i.test(el.getAttribute('autocomplete'))) {
    return { kind: el.inputMode === 'numeric' ? 'pin' : 'password', caret: { masked: true } }
  }
  const kind = el.type === 'number' || /^(numeric|decimal)$/.test(el.inputMode) ? 'number' : 'text'
  if (!read) {
    const caret = !rich && el.selectionStart != null && el.value.length <= 4096
      ? { length: el.value.length, start: el.selectionStart, end: el.selectionEnd } : undefined
    return { kind, caret }
  }
  const selection = getSelection()
  const text = rich ? (el.contains(selection.anchorNode) && el.contains(selection.focusNode) ? selection.toString() : '') :
    el.selectionStart == null ? selection.toString() : el.value.slice(el.selectionStart, el.selectionEnd)
  return text && text.length <= 32768 ? { kind, text } : { kind }
}

export function browserControls(page, input) {
  let id = 0
  async function confirm(focus = false) {
    const { kind, caret } = await page.evaluate(inspect, false)
    return { ok: true, ...(focus && { focus: kind ?? '' }), ...(caret && { caret }) }
  }
  return async c => {
    if (c.op === 'game') {
      if (!await input.dispatch({ ...c, id: ++id })) return { ok: false }
      if (c.type === 'tap' || c.type === 'up' || c.type === 'touchEnd') return confirm(true)
      return { ok: true }
    } else if (c.op === 'copy' || c.op === 'cut') {
      const { text } = await page.evaluate(inspect, true)
      if (!text || (c.op === 'cut' && c.text !== text)) return { ok: false }
      if (c.op === 'copy') return { ...await confirm(), text }
      await page.keyboard.press('Backspace')
    } else if (c.op === 'all') {
      if (!(await page.evaluate(inspect, false)).kind) return { ok: false }
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a')
    } else if (c.op === 'insert') {
      // One Unicode insertion for the entire paste, including combining marks.
      // Canvas games often have key handlers but no editable DOM field.
      if (c.typed === true && /^[a-zA-Z0-9 ]$/.test(c.text) && !(await page.evaluate(inspect, false)).kind) {
        await page.keyboard.press(c.text === ' ' ? 'Space' : c.text)
      } else await page.keyboard.insertText(c.text)
    } else if (c.op === 'key') {
      const chord = [c.ctrl && 'Control', c.alt && 'Alt', c.shift && 'Shift', c.key].filter(Boolean)
      await page.keyboard.press(chord.join('+'))
      if (['Tab','Enter'].includes(c.key)) return confirm(true)
    } else return { ok: false }
    return confirm()
  }
}
