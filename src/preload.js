const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gt', {
  status: () => ipcRenderer.invoke('status'),
  login: () => ipcRenderer.invoke('login'),
  setSetting: (k, v) => ipcRenderer.invoke('set-setting', k, v),
  lists: () => ipcRenderer.invoke('lists'),
  tasks: (listId, showCompleted) => ipcRenderer.invoke('tasks', listId, showCompleted),
  add: (listId, task) => ipcRenderer.invoke('add', listId, task),
  update: (listId, id, patch) => ipcRenderer.invoke('update', listId, id, patch),
  remove: (listId, id) => ipcRenderer.invoke('delete', listId, id),
  clearCompleted: (listId) => ipcRenderer.invoke('clear-completed', listId),
  hide: () => ipcRenderer.send('hide'),
  setPinned: (on) => ipcRenderer.invoke('set-pinned', on),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  updateState: () => ipcRenderer.invoke('update-state'),
  onUpdateReady: (cb) => ipcRenderer.on('update-ready', (_e, v) => cb(v)),
  onPinChanged: (cb) => ipcRenderer.on('pin-changed', (_e, on) => cb(on)),
  onRefresh: (cb) => ipcRenderer.on('refresh', cb),
  onAuthChanged: (cb) => ipcRenderer.on('auth-changed', cb),
});
