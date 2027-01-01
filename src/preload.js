'use strict';
// 预加载：以 contextBridge 暴露最小化、安全的 API 给渲染层。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('langup', {
  getState: () => ipcRenderer.invoke('get-state'),
  install: (name, opts) => ipcRenderer.invoke('install', name, opts),
  uninstall: (name) => ipcRenderer.invoke('uninstall', name),
  doctor: () => ipcRenderer.invoke('doctor'),
  envScript: (shell) => ipcRenderer.invoke('env-script', shell),
  openRoot: () => ipcRenderer.invoke('open-root'),
  confirm: (message) => ipcRenderer.invoke('confirm', message),
  onEvent: (cb) => {
    const listener = (_e, payload) => cb(payload);
    ipcRenderer.on('install-event', listener);
    return () => ipcRenderer.removeListener('install-event', listener);
  },
});