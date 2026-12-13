'use strict'
const { contextBridge, ipcRenderer } = require('electron')
if (process.isMainFrame && location.href === 'wut://app/') {
  const api = {}
  for (const name of ['load', 'create', 'navigate', 'back', 'forward', 'reload', 'close', 'bounds', 'control',
    'loadCloudTabs', 'saveCloudTabs', 'readSession', 'saveSession',
    'hostStatus', 'setHost', 'checkUpdates', 'downloadUpdate']) {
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
