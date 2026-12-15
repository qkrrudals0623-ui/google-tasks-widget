const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const api = require('./tasksApi');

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
};
let settings = { ...defaults };
function loadSettings() {
  try {
    settings = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    settings = { ...defaults };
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
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setOpacity(settings.opacity);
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
  win?.setAlwaysOnTop(settings.alwaysOnTop);
  saveSettings();
  win?.webContents.send('pin-changed', settings.alwaysOnTop);
  if (tray) buildTrayMenu();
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
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = info.version;
    buildTrayMenu();
    win?.webContents.send('update-ready', info.version);
  });
  autoUpdater.on('error', () => {}); // offline etc. — try again later
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 10 * 1000);
  setInterval(check, 6 * 60 * 60 * 1000);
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

function buildTrayMenu() {
  const autoStart = app.getLoginItemSettings(loginItemOpts()).openAtLogin;
  const opacityItem = (v) => ({
    label: `${Math.round(v * 100)}%`,
    type: 'radio',
    checked: Math.abs(settings.opacity - v) < 0.01,
    click: () => {
      settings.opacity = v;
      win.setOpacity(v);
      saveSettings();
    },
  });
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(updateReady
        ? [{ label: `🔄 업데이트 설치 후 재시작 (v${updateReady})`, click: installUpdate }, { type: 'separator' }]
        : []),
      { label: '위젯 보이기/숨기기', click: toggleWindow },
      { label: '새로고침', click: () => win?.webContents.send('refresh') },
      { type: 'separator' },
      {
        label: '항상 위에 표시',
        type: 'checkbox',
        checked: settings.alwaysOnTop,
        click: (item) => setPinned(item.checked),
      },
      { label: '투명도', submenu: [1, 0.92, 0.8, 0.65, 0.5].map(opacityItem) },
      {
        label: 'Windows 시작 시 자동 실행',
        type: 'checkbox',
        checked: autoStart,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked, ...loginItemOpts() });
        },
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
  tray = new Tray(makeTrayIcon());
  tray.setToolTip('Google Tasks 위젯');
  tray.on('click', toggleWindow);
  buildTrayMenu();
}

// ---------- IPC ----------
const wrap = (fn) => async (_e, ...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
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
  createWindow();
  createTray();
  setupAutoUpdate();
});

app.on('before-quit', () => {
  app.isQuitting = true;
});

app.on('window-all-closed', (e) => e.preventDefault());
