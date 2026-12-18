'use strict'
const { contextBridge, ipcRenderer } = require('electron')
if (process.isMainFrame && location.href === 'wut://app/') {
  const api = {linuxWindowPicker: process.platform === 'linux'}
  api.windowShare = (mode, language) => ipcRenderer.invoke('wut:windowShare', mode, language)
  api.floating = box => ipcRenderer.invoke('wut:floating', box)
  api.onGesture = callback => {
    const listener = (_event, type, x, y) => callback(type, x, y)
    ipcRenderer.on('wut:gesture', listener)
    return () => ipcRenderer.removeListener('wut:gesture', listener)
  }
  api.onFullscreen = callback => {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on('wut:fullscreen', listener)
    return () => ipcRenderer.removeListener('wut:fullscreen', listener)
  }
  for (const name of ['load', 'blockAds', 'create', 'navigate', 'back', 'forward', 'quality', 'reload', 'close', 'bounds', 'control',
    'loadCloudTabs', 'saveCloudTabs', 'readSession', 'saveSession',
    'hostStatus', 'setHost', 'inviteHost', 'revokeHostDevice', 'peer', 'checkUpdates', 'downloadUpdate', 'installUpdate', 'streamProfile', 'fullscreen']) {
    api[name] = (...args) => ipcRenderer.invoke('wut:' + name, ...args)
  }
  api.onState = callback => {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on('wut:state', listener)
    return () => ipcRenderer.removeListener('wut:state', listener)
  }
  api.onKeyboard = callback => {
    const listener = (_event, id, kind) => callback(id, kind)
    ipcRenderer.on('wut:keyboard', listener)
    return () => ipcRenderer.removeListener('wut:keyboard', listener)
  }
  contextBridge.exposeInMainWorld('wutDesktop', api)
}
if (process.isMainFrame && process.argv.includes('--wut-fullscreen-exit') && location.href === 'about:blank') {
  window.addEventListener('DOMContentLoaded', () => {
    document.body.style.cssText = 'margin:0;background:#242334;color:#fff;font:14px system-ui'
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.action = 'exit-fullscreen'
    button.setAttribute('aria-label', 'Exit fullscreen (Esc)')
    button.textContent = '⛶  Exit · Esc'
    button.style.cssText = 'width:100vw;height:100vh;border:2px solid #b6a5ff;border-radius:6px;background:#242334;color:#fff;font:inherit;cursor:pointer'
    button.addEventListener('click', event => {
      if (event.isTrusted) ipcRenderer.send('wut:exit-fullscreen')
    })
    document.body.append(button)
  })
}
if (process.isMainFrame && process.argv.includes('--wut-switcher') && location.href === 'about:blank') {
  window.addEventListener('DOMContentLoaded', () => {
    document.body.style.cssText = 'margin:0;display:grid;place-items:center;height:100vh;border-radius:50%;background:#242334;color:#c4baff;font:700 18px system-ui;touch-action:none;cursor:grab;user-select:none'
    document.body.setAttribute('role', 'button')
    document.body.setAttribute('aria-label', 'Next tab')
    ipcRenderer.on('wut:index', (_event, index) => { document.body.textContent = String(index) })
    ipcRenderer.send('wut:ready')
    for (const type of ['down','move','up','cancel']) {
      document.body.addEventListener('pointer' + type, event => {
        if (!event.isTrusted || !event.isPrimary || type === 'down' && event.button !== 0) return
        if (type === 'down') document.body.setPointerCapture(event.pointerId)
        else if (type === 'move' && !document.body.hasPointerCapture(event.pointerId)) return
        event.preventDefault()
        ipcRenderer.send('wut:gesture', type, event.screenX, event.screenY)
      })
    }
  })
}
