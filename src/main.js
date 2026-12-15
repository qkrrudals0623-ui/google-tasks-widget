const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, nativeTheme, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const api = require('./tasksApi');
const comcigan = require('./comcigan');
const neis = require('./neisApi');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win = null;
let tray = null;

// ---------- settings ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const defaults = {
  bounds: null,
  listId: null,
  showCompleted: false,
  alwaysOnTop: false,
  opacity: 0.92,
  clearedAt: {}, // listId -> ISO time of last "모두 숨기기"
  ttWindows: [], // 시간표 창: [{ id, bounds, mode: 'teacher'|'class', target }]
  ttDataDir: null, // 컴시간 알리미 데이터 폴더 (null = 자동 검색)
  meal: null, // 급식 창 설정 (mealDefaults 참고)
  ttEnabled: true, // 설정 > 위젯 관리 > 시간표
  theme: 'system', // 'system' | 'light' | 'dark'
  font: 'suite', // FONTS 키
};

// 설정 > 글꼴 (renderer/fonts.css의 font-family와 짝)
const FONTS = {
  suite: { label: '스위트 (SUITE)', css: '"W-SUITE"' },
  pretendard: { label: '프리텐다드', css: '"W-Pretendard"' },
  gmarket: { label: '지마켓 산스', css: '"W-Gmarket"' },
  paperlogy: { label: '페이퍼로지', css: '"W-Paperlogy"' },
  scoredream: { label: '에스코어 드림', css: '"W-SCoreDream"' },
  wanted: { label: '원티드 산스', css: '"W-WantedSans"' },
  spoqa: { label: '스포카 한 산스 네오', css: '"W-Spoqa"' },
  goorm: { label: '구름 산스', css: '"W-Goorm"' },
  kakao: { label: '카카오 큰글씨', css: '"W-KakaoBig"' },
  malgun: { label: '맑은 고딕 (Windows 기본)', css: '"Malgun Gothic"' },
};
const fontCss = () => (FONTS[settings.font] || FONTS.suite).css;
const mealDefaults = {
  open: false,
  bounds: null,
  school: null, // { officeCode, schoolCode, name, kind, office }
  apiKey: '',
  showAllergy: false,
};
let settings = { ...defaults };
function loadSettings() {
  try {
    settings = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    settings = { ...defaults };
  }
  if (!settings.meal) settings.meal = importOldMealSettings();
  settings.meal = { ...mealDefaults, ...settings.meal };
}

// 따로 쓰던 "급식 위젯"의 학교 설정을 처음 한 번 가져온다
function importOldMealSettings() {
  try {
    const f = path.join(app.getPath('appData'), 'NEIS Meal Widget', 'settings.json');
    const old = JSON.parse(fs.readFileSync(f, 'utf8'));
    return {
      open: !!old.school,
      bounds: old.bounds || null,
      school: old.school || null,
      apiKey: old.apiKey || '',
      showAllergy: !!old.showAllergy,
    };
  } catch {
    return { ...mealDefaults };
  }
}
let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  }, 300);
}

function boundsVisible(b) {
  return screen.getAllDisplays().some(({ workArea: w }) =>
    b.x < w.x + w.width && b.x + b.width > w.x && b.y < w.y + w.height && b.y + 40 > w.y
  );
}

// ---------- icon / theme ----------
const appIcon = () => nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));

function effectiveTheme() {
  if (settings.theme === 'light' || settings.theme === 'dark') return settings.theme;
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}

function broadcastTheme() {
  nativeTheme.themeSource = settings.theme; // 날짜 선택기 등 기본 컨트롤 색
  const t = effectiveTheme();
  for (const w of allWindows()) w.webContents.send('theme-changed', t);
}

// 설정 화면 / 트레이 메뉴 갱신
function prefsChanged() {
  win?.webContents.send('prefs-changed');
  if (tray) buildTrayMenu();
}

// ---------- window ----------
function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  let b = settings.bounds;
  if (!b || !boundsVisible(b)) {
    b = { width: 340, height: 520, x: wa.x + wa.width - 360, y: wa.y + 20 };
  }

  win = new BrowserWindow({
    ...b,
    minWidth: 260,
    minHeight: 220,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    show: false,
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  const remember = () => {
    if (!win.isMinimized()) {
      settings.bounds = win.getBounds();
      saveSettings();
    }
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

// ---------- timetable windows ----------
const ttWins = new Map(); // id -> BrowserWindow

function ttConf(id) {
  return settings.ttWindows.find((w) => w.id === id);
}

function openTimetable(conf) {
  if (!conf) {
    const wa = screen.getPrimaryDisplay().workArea;
    const n = settings.ttWindows.length;
    conf = {
      id: Date.now().toString(36),
      bounds: { width: 330, height: 300, x: wa.x + wa.width - 720 - n * 24, y: wa.y + 20 + n * 24 },
      mode: null,
      target: null,
    };
    settings.ttWindows.push(conf);
    saveSettings();
  }
  if (!boundsVisible(conf.bounds)) {
    const wa = screen.getPrimaryDisplay().workArea;
    conf.bounds = { ...conf.bounds, x: wa.x + 20, y: wa.y + 20 };
  }
  const w = new BrowserWindow({
    ...conf.bounds,
    minWidth: 220,
    minHeight: 140,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  w.loadFile(path.join(__dirname, 'renderer', 'timetable.html'), { query: { id: conf.id } });
  w.once('ready-to-show', () => w.showInactive());
  const remember = () => {
    const c = ttConf(conf.id);
    if (c && !w.isMinimized()) {
      c.bounds = w.getBounds();
      saveSettings();
    }
  };
  w.on('moved', remember);
  w.on('resized', remember);
  w.on('closed', () => ttWins.delete(conf.id));
  ttWins.set(conf.id, w);
  return w;
}

function closeTimetable(id) {
  settings.ttWindows = settings.ttWindows.filter((w) => w.id !== id);
  saveSettings();
  ttWins.get(id)?.destroy();
  prefsChanged();
}

const ttOn = () => settings.ttEnabled && settings.ttWindows.length > 0;

function addTimetable() {
  settings.ttEnabled = true;
  openTimetable();
  prefsChanged();
}

function setTimetableEnabled(on) {
  settings.ttEnabled = !!on;
  if (on) {
    if (!settings.ttWindows.length) openTimetable();
    else for (const c of settings.ttWindows) if (!ttWins.has(c.id)) openTimetable(c);
  } else {
    for (const w of ttWins.values()) w.destroy(); // 창 설정(선택한 교사/학급, 위치)은 남겨 둠
  }
  saveSettings();
  prefsChanged();
}

// 알리미가 시간표를 새로 받으면 (파일 수정 시각 변경) 열린 시간표 창에 알린다
let ttStamp = '';
function watchTimetableFiles() {
  setInterval(() => {
    if (!ttWins.size) return;
    let stamp = '';
    try {
      stamp = comcigan.dataFiles(settings.ttDataDir).map((f) => fs.statSync(f).mtimeMs).join('|');
    } catch {}
    if (stamp !== ttStamp) {
      if (ttStamp) for (const w of ttWins.values()) w.webContents.send('tt-changed');
      ttStamp = stamp;
    }
  }, 30 * 1000);
}

// ---------- meal window (NEIS 급식) ----------
let mealWin = null;
const mealAlive = () => mealWin && !mealWin.isDestroyed();

function mealDefaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  return { width: 300, height: 420, x: wa.x + wa.width - 680, y: wa.y + 20 };
}

function createMealWindow() {
  let b = settings.meal.bounds;
  if (!b || !boundsVisible(b)) b = mealDefaultBounds();
  mealWin = new BrowserWindow({
    ...b,
    minWidth: 220,
    minHeight: 200,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mealWin.loadFile(path.join(__dirname, 'renderer', 'meal.html'));
  mealWin.once('ready-to-show', () => mealWin.showInactive());
  const remember = () => {
    if (mealAlive() && !mealWin.isMinimized()) {
      settings.meal.bounds = mealWin.getBounds();
      saveSettings();
    }
  };
  mealWin.on('moved', remember);
  mealWin.on('resized', remember);
  mealWin.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      hideMeal();
    }
  });
  mealWin.on('closed', () => (mealWin = null));
}

function showMeal() {
  if (!mealAlive()) createMealWindow();
  else {
    mealWin.show();
    mealWin.focus();
  }
  settings.meal.open = true;
  saveSettings();
  prefsChanged();
}

function hideMeal() {
  if (mealAlive()) mealWin.hide();
  settings.meal.open = false;
  saveSettings();
  prefsChanged();
}

function toggleMeal() {
  if (mealAlive() && mealWin.isVisible()) hideMeal();
  else showMeal();
}

function sendToMeal(channel, ...args) {
  if (!mealAlive()) return;
  const wc = mealWin.webContents;
  if (wc.isLoading()) wc.once('did-finish-load', () => setTimeout(() => wc.send(channel, ...args), 300));
  else wc.send(channel, ...args);
}

const mealSettingsView = () => ({ ...settings.meal, alwaysOnTop: settings.alwaysOnTop });

const allWindows = () => [win, mealWin, ...ttWins.values()].filter((w) => w && !w.isDestroyed());

function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else {
    win.show();
    win.focus();
  }
}

// ---------- tray ----------
function makeTrayIcon() {
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const d = Math.hypot(x - c + 0.5, y - c + 0.5);
      // check mark: two line segments
      const onCheck =
        (Math.abs(y - (x + 8)) <= 1.6 && x >= 8 && x <= 14) ||
        (Math.abs(y - (-x + 36)) <= 1.6 && x >= 13 && x <= 24);
      if (d <= c - 1) {
        const [r, g, bl] = onCheck ? [255, 255, 255] : [26, 115, 232];
        buf[i] = bl; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = 255; // BGRA
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function setPinned(on) {
  settings.alwaysOnTop = !!on;
  for (const w of allWindows()) {
    w.setAlwaysOnTop(settings.alwaysOnTop);
    w.webContents.send('pin-changed', settings.alwaysOnTop);
  }
  saveSettings();
  prefsChanged();
}

// 투명도 = 창 배경(카드)만 투명하게. 글자는 그대로 선명하게 유지.
// (Windows에서 transparent 창에 BrowserWindow.setOpacity를 쓰면 투명해지지 않고 어두워지기만 함)
const clampOpacity = (v) => Math.max(0.2, Math.min(1, Number(v) || 1));
function setOpacity(v) {
  settings.opacity = clampOpacity(v);
  for (const w of allWindows()) w.webContents.send('opacity-changed', settings.opacity);
  saveSettings();
  prefsChanged();
}

function openSettings() {
  win?.show();
  win?.focus();
  win?.webContents.send('open-settings');
}

// ---------- auto update (installer build only) ----------
let autoUpdater = null;
let updateReady = null; // version string once downloaded

function setupAutoUpdate() {
  if (!app.isPackaged) return;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => !updateReady && setUpdateStatus({ state: 'checking' }));
  autoUpdater.on('update-not-available', () => !updateReady && setUpdateStatus({ state: 'latest' }));
  autoUpdater.on('update-available', (info) => setUpdateStatus({ state: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) =>
    setUpdateStatus({ ...updateStatus, state: 'downloading', percent: Math.round(p.percent || 0) })
  );
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = info.version;
    setUpdateStatus({ state: 'ready', version: info.version });
    buildTrayMenu();
    win?.webContents.send('update-ready', info.version);
  });
  autoUpdater.on('error', (e) => {
    // offline etc. — try again later
    if (!updateReady) setUpdateStatus({ state: 'error', message: String(e?.message || e).split('\n')[0] });
  });
  setTimeout(checkForUpdates, 10 * 1000);
  setInterval(checkForUpdates, 6 * 60 * 60 * 1000);
}

let updateStatus = { state: 'idle' }; // dev | idle | checking | latest | downloading | ready | error
function setUpdateStatus(s) {
  updateStatus = s;
  win?.webContents.send('update-status', s);
}

async function checkForUpdates() {
  if (!app.isPackaged || !autoUpdater) return { state: 'dev' };
  if (updateReady || updateStatus.state === 'downloading') return updateStatus;
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    setUpdateStatus({ state: 'error', message: String(e?.message || e).split('\n')[0] });
  }
  return updateStatus;
}

function installUpdate() {
  if (!autoUpdater || !updateReady) return;
  app.isQuitting = true;
  autoUpdater.quitAndInstall(true, true); // silent install, then relaunch
}

function loginItemOpts() {
  return app.isPackaged
    ? {}
    : { path: process.execPath, args: [path.resolve(app.getAppPath())] };
}

const isAutoStart = () => app.getLoginItemSettings(loginItemOpts()).openAtLogin;
function setAutoStart(on) {
  app.setLoginItemSettings({ openAtLogin: !!on, ...loginItemOpts() });
  prefsChanged();
}

function buildTrayMenu() {
  const autoStart = isAutoStart();
  const opacityItem = (v) => ({
    label: `${Math.round(v * 100)}%`,
    type: 'radio',
    checked: Math.abs(settings.opacity - v) < 0.01,
    click: () => setOpacity(v),
  });
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(updateReady
        ? [{ label: `🔄 업데이트 설치 후 재시작 (v${updateReady})`, click: installUpdate }, { type: 'separator' }]
        : []),
      { label: '위젯 보이기/숨기기', click: toggleWindow },
      {
        label: '새로고침',
        click: () => {
          win?.webContents.send('refresh');
          sendToMeal('meal-refresh');
        },
      },
      { label: '⚙ 설정', click: openSettings },
      { type: 'separator' },
      {
        label: '🍱 급식',
        type: 'checkbox',
        checked: settings.meal.open,
        click: (item) => (item.checked ? showMeal() : hideMeal()),
      },
      {
        label: '📅 시간표',
        type: 'checkbox',
        checked: ttOn(),
        click: (item) => setTimetableEnabled(item.checked),
      },
      { label: '📅 시간표 창 추가', click: addTimetable },
      {
        label: settings.meal.school ? `🍱 급식 학교 변경 (${settings.meal.school.name})` : '🍱 급식 학교 선택',
        click: () => {
          showMeal();
          sendToMeal('meal-change-school');
        },
      },
      { type: 'separator' },
      {
        label: '항상 위에 표시',
        type: 'checkbox',
        checked: settings.alwaysOnTop,
        click: (item) => setPinned(item.checked),
      },
      { label: '투명도', submenu: [1, 0.9, 0.75, 0.6, 0.45, 0.3].map(opacityItem) },
      {
        label: 'Windows 시작 시 자동 실행',
        type: 'checkbox',
        checked: autoStart,
        click: (item) => setAutoStart(item.checked),
      },
      {
        label: '위치 초기화',
        click: () => {
          const wa = screen.getPrimaryDisplay().workArea;
          win.setBounds({ width: 340, height: 520, x: wa.x + wa.width - 360, y: wa.y + 20 });
          win.show();
        },
      },
      { type: 'separator' },
      {
        label: '로그아웃',
        enabled: auth.isLoggedIn(),
        click: () => {
          auth.logout();
          win?.webContents.send('auth-changed');
          buildTrayMenu();
        },
      },
      { label: `버전 ${app.getVersion()}`, enabled: false },
      {
        label: '종료',
        click: () => {
          app.isQuitting = true;
          app.quit();
        },
      },
    ])
  );
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(img.isEmpty() ? makeTrayIcon() : img);
  tray.setToolTip('Google Tasks 위젯');
  tray.on('click', toggleWindow);
  buildTrayMenu();
}

// ---------- IPC ----------
const wrap = (fn) => async (_e, ...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (e) {
    const msg = e.name === 'TimeoutError' || /fetch failed|net::ERR_/.test(e.message)
      ? '인터넷 연결을 확인해 주세요'
      : String(e.message || e);
    return { ok: false, error: msg };
  }
};

function registerIpc() {
  ipcMain.handle('status', wrap(async () => ({
    hasCredentials: !!auth.loadCredentials(),
    credentialPaths: auth.credentialCandidates(),
    loggedIn: auth.isLoggedIn(),
    settings,
  })));
  ipcMain.handle('login', wrap(async () => {
    await auth.login();
    buildTrayMenu();
    win?.show();
    win?.focus();
  }));
  ipcMain.handle('set-setting', wrap(async (key, value) => {
    if (key in defaults) {
      settings[key] = value;
      saveSettings();
    }
  }));
  ipcMain.handle('lists', wrap(() => api.listTaskLists()));
  ipcMain.handle('tasks', wrap((listId, showCompleted) => api.listTasks(listId, showCompleted)));
  ipcMain.handle('add', wrap((listId, task) => api.addTask(listId, task)));
  ipcMain.handle('update', wrap((listId, id, patch) => api.updateTask(listId, id, patch)));
  ipcMain.handle('delete', wrap((listId, id) => api.deleteTask(listId, id)));
  ipcMain.handle('clear-completed', wrap((listId) => api.clearCompleted(listId)));
  ipcMain.on('hide', () => win?.hide());
  ipcMain.handle('set-pinned', wrap(async (on) => setPinned(on)));
  ipcMain.handle('install-update', wrap(async () => installUpdate()));
  ipcMain.handle('update-state', wrap(async () => updateReady));
  ipcMain.handle('check-update', wrap(async () => checkForUpdates()));
  ipcMain.handle('update-status', wrap(async () => (app.isPackaged ? updateStatus : { state: 'dev' })));

  // 시간표
  ipcMain.handle('tt-open', wrap(async () => addTimetable()));
  ipcMain.handle('tt-conf', wrap(async (id) => ttConf(id) || null));
  ipcMain.handle('tt-set', wrap(async (id, patch) => {
    const c = ttConf(id);
    if (c) {
      Object.assign(c, { mode: patch.mode, target: patch.target });
      saveSettings();
    }
  }));
  ipcMain.handle('tt-options', wrap(async () => comcigan.options(settings.ttDataDir)));
  ipcMain.handle('tt-get', wrap(async (sel, weekIndex) => comcigan.timetable(sel, weekIndex, settings.ttDataDir)));
  ipcMain.on('tt-close', (_e, id) => closeTimetable(id));
  ipcMain.handle('pinned', wrap(async () => settings.alwaysOnTop));

  // 급식
  ipcMain.handle('meal-toggle', wrap(async () => toggleMeal()));
  ipcMain.handle('meal-settings', wrap(async () => mealSettingsView()));
  ipcMain.handle('meal-set-setting', wrap(async (key, value) => {
    if (['school', 'showAllergy', 'apiKey'].includes(key)) {
      settings.meal[key] = value;
      saveSettings();
      if (key === 'school') buildTrayMenu();
    }
  }));
  ipcMain.handle('meal-search-school', wrap((name) => neis.searchSchool(name, settings.meal.apiKey)));
  ipcMain.handle('meal-meals', wrap((date) => {
    const s = settings.meal.school;
    if (!s) throw new Error('학교를 먼저 선택해 주세요');
    return neis.getMeals(s.officeCode, s.schoolCode, date, settings.meal.apiKey);
  }));
  ipcMain.on('meal-hide', () => hideMeal());

  // 설정
  ipcMain.handle('theme', () => effectiveTheme());
  ipcMain.handle('opacity', () => clampOpacity(settings.opacity));
  ipcMain.handle('font', () => fontCss());
  ipcMain.handle('fonts', wrap(async () => ({
    current: FONTS[settings.font] ? settings.font : 'suite',
    list: Object.entries(FONTS).map(([key, f]) => ({ key, label: f.label })),
  })));
  ipcMain.handle('set-font', wrap(async (key) => {
    if (!FONTS[key]) return;
    settings.font = key;
    saveSettings();
    for (const w of allWindows()) w.webContents.send('font-changed', fontCss());
  }));
  ipcMain.handle('prefs', wrap(async () => ({
    theme: settings.theme,
    opacity: settings.opacity,
    alwaysOnTop: settings.alwaysOnTop,
    autoStart: isAutoStart(),
    mealOn: settings.meal.open,
    ttOn: ttOn(),
    version: app.getVersion(),
  })));
  ipcMain.handle('set-widget', wrap(async (name, on) => {
    if (name === 'meal') on ? showMeal() : hideMeal();
    if (name === 'timetable') setTimetableEnabled(on);
    if (name === 'timetable-add') addTimetable();
  }));
  ipcMain.handle('set-theme', wrap(async (t) => {
    if (!['system', 'light', 'dark'].includes(t)) return;
    settings.theme = t;
    saveSettings();
    broadcastTheme();
    prefsChanged();
  }));
  ipcMain.handle('set-opacity', wrap(async (v) => setOpacity(v)));
  ipcMain.handle('set-autostart', wrap(async (on) => setAutoStart(on)));
}

// ---------- app ----------
app.on('second-instance', () => {
  win?.show();
  win?.focus();
});

app.whenReady().then(() => {
  app.setAppUserModelId('GoogleTasksWidget');
  loadSettings();
  registerIpc();
  nativeTheme.themeSource = settings.theme;
  nativeTheme.on('updated', () => settings.theme === 'system' && broadcastTheme());
  createWindow();
  if (settings.ttEnabled) for (const c of settings.ttWindows) openTimetable(c);
  if (settings.meal.open) createMealWindow();
  watchTimetableFiles();
  createTray();
  setupAutoUpdate();
});

app.on('before-quit', () => {
  app.isQuitting = true;
});

app.on('window-all-closed', (e) => e.preventDefault());
