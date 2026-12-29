const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gt', {
  status: () => ipcRenderer.invoke('status'),
  login: () => ipcRenderer.invoke('login'),
  setSetting: (k, v) => ipcRenderer.invoke('set-setting', k, v),
  lists: () => ipcRenderer.invoke('lists'),
  listCounts: () => ipcRenderer.invoke('list-counts'),
  addList: (title) => ipcRenderer.invoke('list-add', title),
  renameList: (id, title) => ipcRenderer.invoke('list-rename', id, title),
  deleteList: (id) => ipcRenderer.invoke('list-delete', id),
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
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  updateStatus: () => ipcRenderer.invoke('update-status'),
  onUpdateStatus: (cb) => ipcRenderer.on('update-status', (_e, s) => cb(s)),
  onPinChanged: (cb) => ipcRenderer.on('pin-changed', (_e, on) => cb(on)),
  onRefresh: (cb) => ipcRenderer.on('refresh', cb),
  onAuthChanged: (cb) => ipcRenderer.on('auth-changed', cb),

  // 시간표
  ttOpen: () => ipcRenderer.invoke('tt-open'),
  ttConf: (id) => ipcRenderer.invoke('tt-conf', id),
  ttSet: (id, patch) => ipcRenderer.invoke('tt-set', id, patch),
  ttOptions: () => ipcRenderer.invoke('tt-options'),
  myTtGet: () => ipcRenderer.invoke('my-tt-get'),
  myTtSet: (data) => ipcRenderer.invoke('my-tt-set', data),
  ttGet: (sel, weekIndex) => ipcRenderer.invoke('tt-get', sel, weekIndex),
  ttClose: (id) => ipcRenderer.send('tt-close', id),
  pinned: () => ipcRenderer.invoke('pinned'),
  onTtChanged: (cb) => ipcRenderer.on('tt-changed', cb),
  ttBell: () => ipcRenderer.invoke('tt-bell'), // 요일별 교시 시각 (지금 수업 표시용)
  bellGet: () => ipcRenderer.invoke('tt-bell-get'),
  bellSet: (data) => ipcRenderer.invoke('tt-bell-set', data),

  // 알림 · 백업
  tasksSeen: (listId, tasks) => ipcRenderer.send('tasks-seen', listId, tasks),
  taskNotifyGet: () => ipcRenderer.invoke('task-notify-get'),
  taskNotifySet: (patch) => ipcRenderer.invoke('task-notify-set', patch),
  testNotice: () => ipcRenderer.invoke('notice-test'),
  noticeClick: (id, run) => ipcRenderer.send('notice-click', id, !!run),
  backupExport: () => ipcRenderer.invoke('backup-export'),
  backupImport: () => ipcRenderer.invoke('backup-import'),

  // 급식
  mealToggle: () => ipcRenderer.invoke('meal-toggle'),

  // 설정
  prefs: () => ipcRenderer.invoke('prefs'),
  setWidget: (name, on) => ipcRenderer.invoke('set-widget', name, on),
  setTheme: (t) => ipcRenderer.invoke('set-theme', t),
  setOpacity: (v) => ipcRenderer.invoke('set-opacity', v),
  fonts: () => ipcRenderer.invoke('fonts'),
  msgState: (force) => ipcRenderer.invoke('msg-state', !!force),
  msgSet: (patch) => ipcRenderer.invoke('msg-set', patch),
  msgClean: () => ipcRenderer.invoke('msg-clean'),
  msgCopyPrompt: () => ipcRenderer.invoke('msg-copy-prompt'),
  msgOpenFolder: () => ipcRenderer.invoke('msg-open-folder'),
  msgSync: () => ipcRenderer.invoke('msg-sync'),
  msgRunAI: () => ipcRenderer.invoke('msg-run-ai'),
  msgPickCli: (clear) => ipcRenderer.invoke('msg-pick-cli', !!clear),
  msgOpenInstall: (tool) => ipcRenderer.invoke('msg-open-install', tool),
  msgOpenLogin: (tool) => ipcRenderer.invoke('msg-open-login', tool),
  msgTeachers: () => ipcRenderer.invoke('msg-teachers'),
  msgTtText: (tid) => ipcRenderer.invoke('msg-tt-text', tid),
  onMsgChanged: (cb) => ipcRenderer.on('msg-changed', cb),
  setFont: (key) => ipcRenderer.invoke('set-font', key),
  setAutoStart: (on) => ipcRenderer.invoke('set-autostart', on),
  onPrefsChanged: (cb) => ipcRenderer.on('prefs-changed', cb),
  whatsNew: () => ipcRenderer.invoke('whats-new'),
  showWhatsNew: () => ipcRenderer.invoke('show-whats-new'),
  openSettings: (tab) => ipcRenderer.invoke('open-settings-window', tab),
  onSettingsTab: (cb) => ipcRenderer.on('settings-tab', (_e, tab) => cb(tab)),
  arrangeWidgets: () => ipcRenderer.invoke('arrange-widgets'), // 켜 둔 위젯을 겹치지 않게 나란히
  setTaskSource: (src) => ipcRenderer.invoke('set-task-source', src), // 'google' | 'local'(로그인 없이 이 PC에만 저장)
  // 처음 설치 안내
  setupState: () => ipcRenderer.invoke('setup-state'),
  setupFinish: (widgets) => ipcRenderer.invoke('setup-finish', widgets),
  showSetup: () => ipcRenderer.invoke('show-setup'),
});

// 테마: 모든 창에서 <html data-theme="dark|light"> 자동 적용
function applyTheme(t) {
  const set = () => (document.documentElement.dataset.theme = t);
  if (document.documentElement) set();
  else document.addEventListener('DOMContentLoaded', set, { once: true });
}
ipcRenderer.invoke('theme').then(applyTheme).catch(() => {});
ipcRenderer.on('theme-changed', (_e, t) => applyTheme(t));

// 투명도: 카드 배경 알파값(--card-alpha)만 바꿔서 글자는 선명하게 유지
function applyOpacity(v) {
  const set = () => document.documentElement.style.setProperty('--card-alpha', String(v));
  if (document.documentElement) set();
  else document.addEventListener('DOMContentLoaded', set, { once: true });
}
ipcRenderer.invoke('opacity').then(applyOpacity).catch(() => {});
ipcRenderer.on('opacity-changed', (_e, v) => applyOpacity(v));

// "Made by 우라늄": 가장 넓은 위젯 창 하나에만 오른쪽 아래에 옅게 표시 (main.js updateCredit)
function showCredit(on) {
  const set = () => {
    let e = document.getElementById('madeByCredit');
    if (!on) return e && e.remove();
    if (e) return;
    e = document.createElement('div');
    e.id = 'madeByCredit';
    e.textContent = 'Made by 우라늄';
    e.style.cssText = 'position:fixed;right:16px;bottom:8px;font-size:10px;line-height:1;opacity:0.3;pointer-events:none;white-space:nowrap;z-index:5;color:inherit;user-select:none;';
    document.body.append(e);
  };
  if (document.body) set();
  else document.addEventListener('DOMContentLoaded', set, { once: true });
}
ipcRenderer.invoke('credit-me').then(showCredit).catch(() => {});
ipcRenderer.on('credit', (_e, on) => showCredit(on));

// 글꼴: renderer/fonts.css가 --app-font 변수를 사용
function applyFont(css) {
  const set = () => document.documentElement.style.setProperty('--app-font', css);
  if (document.documentElement) set();
  else document.addEventListener('DOMContentLoaded', set, { once: true });
}
ipcRenderer.invoke('font').then(applyFont).catch(() => {});
ipcRenderer.on('font-changed', (_e, css) => applyFont(css));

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

// 학사일정 창 (src/renderer/calendar.js) 전용 API
contextBridge.exposeInMainWorld('cal', {
  settings: () => ipcRenderer.invoke('cal-settings'),
  month: (ym, force) => ipcRenderer.invoke('cal-month', ym, force),
  setSetting: (k, v) => ipcRenderer.invoke('cal-set-setting', k, v),
  events: () => ipcRenderer.invoke('cal-events'),
  saveEvent: (ev) => ipcRenderer.invoke('cal-event-save', ev),
  deleteEvent: (id) => ipcRenderer.invoke('cal-event-delete', id),
  searchSchool: (name) => ipcRenderer.invoke('cal-search-school', name),
  setSchool: (school) => ipcRenderer.invoke('cal-set-school', school),
  hide: () => ipcRenderer.send('cal-hide'),
  setPinned: (on) => ipcRenderer.invoke('set-pinned', on),
  onPinChanged: (cb) => ipcRenderer.on('pin-changed', (_e, on) => cb(on)),
  onRefresh: (cb) => ipcRenderer.on('cal-refresh', cb),
  onSettingsChanged: (cb) => ipcRenderer.on('cal-settings-changed', (_e, s) => cb(s)),
  onEventsChanged: (cb) => ipcRenderer.on('cal-events-changed', cb), // Google 캘린더에서 바뀐 일정이 들어옴
  // Google 캘린더 연동 (설정 창에서도 사용)
  gcalState: () => ipcRenderer.invoke('cal-gcal-state'),
  gcalConnect: () => ipcRenderer.invoke('cal-gcal-connect'),
  gcalSync: () => ipcRenderer.invoke('cal-gcal-sync'),
  gcalDisconnect: () => ipcRenderer.invoke('cal-gcal-disconnect'),
  gcalPoke: () => ipcRenderer.send('cal-gcal-poke'),
  onGcalChanged: (cb) => ipcRenderer.on('cal-gcal-changed', (_e, s) => cb(s)),
});

// 명렬표 창 (src/renderer/roster.js) 전용 API
contextBridge.exposeInMainWorld('roster', {
  load: () => ipcRenderer.invoke('roster-load'),
  save: (data) => ipcRenderer.invoke('roster-save', data),
  hide: () => ipcRenderer.send('roster-hide'),
  saveTemplate: () => ipcRenderer.invoke('roster-template'),
  onChanged: (cb) => ipcRenderer.on('roster-changed', cb),
  setPinned: (on) => ipcRenderer.invoke('set-pinned', on),
  onPinChanged: (cb) => ipcRenderer.on('pin-changed', (_e, on) => cb(on)),
});
