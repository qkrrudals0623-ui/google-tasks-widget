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

  // 시간표
  ttOpen: () => ipcRenderer.invoke('tt-open'),
  ttConf: (id) => ipcRenderer.invoke('tt-conf', id),
  ttSet: (id, patch) => ipcRenderer.invoke('tt-set', id, patch),
  ttOptions: () => ipcRenderer.invoke('tt-options'),
  ttGet: (sel, weekIndex) => ipcRenderer.invoke('tt-get', sel, weekIndex),
  ttClose: (id) => ipcRenderer.send('tt-close', id),
  pinned: () => ipcRenderer.invoke('pinned'),
  onTtChanged: (cb) => ipcRenderer.on('tt-changed', cb),

  // 급식
  mealToggle: () => ipcRenderer.invoke('meal-toggle'),
});

// 급식 창 (src/renderer/meal.js) 전용 API
contextBridge.exposeInMainWorld('meal', {
  settings: () => ipcRenderer.invoke('meal-settings'),
  setSetting: (k, v) => ipcRenderer.invoke('meal-set-setting', k, v),
  searchSchool: (name) => ipcRenderer.invoke('meal-search-school', name),
  meals: (date) => ipcRenderer.invoke('meal-meals', date),
  hide: () => ipcRenderer.send('meal-hide'),
  setPinned: (on) => ipcRenderer.invoke('set-pinned', on),
  onPinChanged: (cb) => ipcRenderer.on('pin-changed', (_e, on) => cb(on)),
  onRefresh: (cb) => ipcRenderer.on('meal-refresh', cb),
  onChangeSchool: (cb) => ipcRenderer.on('meal-change-school', cb),
  onSettingsChanged: (cb) => ipcRenderer.on('meal-settings-changed', (_e, s) => cb(s)),
});
