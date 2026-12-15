'use strict'
// This preload is never exposed via contextBridge. Forward only a field
// category after trusted activation, never a value, selector or selection.
const {ipcRenderer} = require('electron')
const editor = window.WutEditor
// Desktop fields retain Chromium's native keyboard/IME behavior. The shell's
// explicit keyboard button can still send edits to the selected native tab.
// Preserve the editor's sticky private-field classification without changing
// input modes. A later show-password toggle must not expose a private preview.
for (const name of ['pointerdown','touchstart','focus']) document.addEventListener(name, event => {
  const field = editor.field(event.composedPath()[0])
  if (field) editor.kind(field)
}, {capture:true,passive:true})
document.addEventListener('click', event => {
  if (!event.isTrusted || event.button !== 0) return
  const element = event.composedPath()[0]
  const field = editor.field(element) ?? editor.field(element.closest?.('label')?.control)
  let kind = field && field === editor.current() ? editor.kind(field) : ''
  if (field && /^(numeric|decimal)$/.test(field.inputMode)) {
    if (kind === 'text') kind = 'number'
    else if (kind === 'password') kind = 'pin'
  }
  ipcRenderer.send('wut:field', kind)
}, true)

// One-way, exact-origin rendering hints in the existing isolated world.
// The page must opt in. A declaration cannot prove that a hint was obeyed.
const acceptsQuality = () => !!document.querySelector('meta[name="wut-local-performance"][content="1"]')
window.addEventListener('DOMContentLoaded', () => {
  if (window === window.top) ipcRenderer.send('wut:quality-support', location.origin, acceptsQuality())
}, {once:true})
ipcRenderer.on('wut:local-quality', (_event, origin, payload) => {
  if (origin !== location.origin || window !== window.top) return
  const optedIn = acceptsQuality()
  ipcRenderer.send('wut:quality-support', origin, optedIn)
  if (optedIn) window.postMessage(payload, origin)
})
