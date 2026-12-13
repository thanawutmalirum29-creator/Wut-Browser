'use strict'
// This preload is never exposed via contextBridge. Forward only a field
// category after trusted activation, never a value, selector or selection.
const {ipcRenderer} = require('electron')
const editor = window.WutEditor
editor.install()
document.addEventListener('click', event => {
  if (!event.isTrusted || event.button !== 0) return
  const element = event.composedPath()[0]
  const field = editor.field(element) ?? editor.field(element.closest?.('label')?.control)
  ipcRenderer.send('wut:field', field && field === editor.current() ? editor.kind(field) : '')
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
