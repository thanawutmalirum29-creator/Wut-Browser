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
