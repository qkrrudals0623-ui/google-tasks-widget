const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, nativeTheme, screen, globalShortcut } = require('electron');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const googleApi = require('./tasksApi');
const localApi = require('./localTasks');
// 할 일 저장 위치: 'google'(Google Tasks, 로그인 필요) | 'local'(이 PC에만 저장, 로그인 없이) — 같은 함수 모양이라 어느 쪽이든 아래 코드는 그대로
const taskIsLocal = () => settings.taskSource === 'local';
const api = new Proxy({}, { get: (_t, k) => (...a) => (taskIsLocal() ? localApi : googleApi)[k](...a) });
const tasksReady = () => taskIsLocal() || auth.isLoggedIn();
const comcigan = require('./comcigan');
const neis = require('./neisApi');
const messenger = require('./messenger');
const desktopToggle = require('./desktopToggle');
const bellLib = require('./bell');
const notifier = require('./notifier');
const { createReminders, normTaskNotify, TASK_LEADS } = require('./reminders');
const gcalApi = require('./gcalApi');
const gcalSync = require('./gcalSync');
const backup = require('./backup');
const layout = require('./layout');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win = null;
let tray = null;

// ---------- settings ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const localTasksFile = () => path.join(app.getPath('userData'), 'local-tasks.json');
const defaults = {
  bounds: null,
  listId: null,
  showCompleted: false,
  taskSort: 'due', // 할 일 정렬: 'due'(기한순) | 'manual'(Google Tasks 순서)
  alwaysOnTop: false,
  opacity: 0.92,
  clearedAt: {}, // listId -> ISO time of last "모두 숨기기"
  ttWindows: [], // 시간표 창: [{ id, bounds, mode: 'teacher'|'class', target }]
  ttDataDir: null, // 컴시간 알리미 데이터 폴더 (null = 자동 검색)
  meal: null, // 급식 창 설정 (mealDefaults 참고)
  roster: null, // 명렬표 창 설정 { open, bounds } (학생 명단은 roster.json에 따로 저장)
  calendar: null, // 캘린더 창 설정 { open, bounds, view, showNeis } (학교는 settings.meal.school 공용, 학사일정은 calendar-cache.json, 내 일정은 calendar-events.json)
  ttEnabled: true, // 설정 > 위젯 관리 > 시간표
  theme: 'system', // 'system' | 'light' | 'dark'
  font: 'suite', // FONTS 키
  lastSeenVersion: '', // 업데이트 안내 팝업을 마지막으로 보여 준 버전
  myTimetable: null, // 직접 입력한 내 시간표 { periods, cells: [교시][요일(월~금)] = '과학 3-3' } (컴시간 알리미 없이 사용)
  bell: null, // 교시별 시작 시각(요일마다 다를 수 있음) + 수업 알림 — bell.js normBell
  taskNotify: null, // 할 일 마감 알림 { morning, morningAt, before, lead } — reminders.js
  notifySent: null, // 오늘 이미 보낸 알림 { date, keys } (같은 알림을 두 번 보내지 않게)
  gcal: null, // Google 캘린더 연동 { enabled, last: { at, ok, error?, stats? } }
  taskSource: 'google', // 할 일 저장 위치: 'google' | 'local'(로그인 없이 이 PC에만)
  setupDone: false, // 처음 설치 안내(학교 → 로그인 → 위젯 고르기)를 마쳤는지. 예전부터 쓰던 사용자는 loadSettings가 true로 둠
};

// 설정 > 글꼴 (renderer/fonts.css의 font-family와 짝)
const FONTS = {
  suite: { label: '수트 (SUITE)', css: '"W-SUITE"' },
  nanumneo: { label: '나눔스퀘어 네오', css: '"W-NanumSquareNeo"' },
  notosans: { label: '본고딕 (Noto Sans KR)', css: '"W-NotoSans"' },
  notoserif: { label: 'Noto Serif KR (명조)', css: '"W-NotoSerif"' },
  nexon: { label: '넥슨 Lv.2 고딕', css: '"W-NexonLv2"' },
  mongtori: { label: '그리운 몽토리체', css: '"W-Mongtori"' },
  heejoy: { label: '희조이', css: '"W-Heejoy"' },
  freesentation: { label: '프리젠테이션', css: '"W-Freesentation"' },
  gangwon: { label: '강원교육새음체', css: '"W-GangwonSaeeum"' },
  parkdahyun: { label: '온글잎 박다현체', css: '"W-ParkDaHyun"' },
};
const fontCss = () => (FONTS[settings.font] || FONTS.suite).css;
const mealDefaults = {
  open: false,
  bounds: null,
  school: null, // { officeCode, schoolCode, name, kind, office }
  apiKey: '',
  showAllergy: false,
};
// ---------- 안전한 JSON 저장 ----------
// 갑자기 전원이 꺼져도 파일이 깨지지 않도록: 임시 파일에 쓰고 → 이전 파일은 .bak로 → 교체.
// 읽을 때 본 파일이 깨졌으면 .bak에서 복구. (설정·위치·명렬표가 초기화되지 않게)
function writeJsonSafe(file, obj, pretty = true) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, pretty ? 2 : 0));
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  } catch {}
  fs.renameSync(tmp, file);
}
function readJsonSafe(file) {
  for (const f of [file, file + '.bak']) {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {}
  }
  return null;
}

let settings = { ...defaults };
function loadSettings() {
  const saved = readJsonSafe(settingsFile());
  settings = { ...defaults, ...(saved || {}) };
  if (saved && saved.setupDone === undefined) settings.setupDone = true; // 이 기능이 생기기 전부터 쓰던 사용자에게는 처음 안내를 보이지 않음
  if (!settings.meal) settings.meal = importOldMealSettings();
  settings.meal = { ...mealDefaults, ...settings.meal };
  settings.roster = { open: false, bounds: null, ...settings.roster };
  settings.calendar = { open: false, bounds: null, view: 'month', showNeis: true, monthStyle: 'text', dday: true, ddayAuto: true, weekStart: 'mon', ...settings.calendar };
  settings.bell = bellLib.normBell(settings.bell);
  settings.taskNotify = normTaskNotify(settings.taskNotify);
  settings.gcal = { enabled: false, last: null, ...settings.gcal };
  // 📨 메신저 쪽지 수집 (원하는 사람만 켬) — enabled, dir, tool('claude'|'codex'), profile, last
  settings.messenger = {
    enabled: false, dir: null, tool: 'claude', profile: {}, last: null,
    aiAuto: true, // 2시간마다 PC의 Claude Code / Codex로 자동 분류 (방법 A)
    aiLast: null, // { at, ok, message|error }
    aiSig: '', // 마지막으로 분류한 쪽지 파일 상태 (새 쪽지가 없으면 건너뜀)
    autoClean: true, // 분류가 끝난 쪽지는 한 달이 지나면 자동 정리
    cleanLast: null, // { at, removed, freed }
    cliPath: {}, // { claude?, codex? } 자동으로 못 찾을 때 사용자가 직접 고른 실행 파일
    ...settings.messenger,
  };
  for (const t of ['claude', 'codex']) messenger.setCustomCli(t, settings.messenger.cliPath?.[t]);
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
  saveTimer = setTimeout(saveSettingsNow, 300);
}
// 종료·업데이트·PC 끄기 직전에는 기다리지 않고 바로 저장
function saveSettingsNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    writeJsonSafe(settingsFile(), settings);
  } catch {}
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
  settingsSend('prefs-changed');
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
    minimizable: false, // 바탕화면 보기(Ctrl+Alt+W)·Win+M에도 위젯은 남게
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
    minimizable: false, // 바탕화면 보기(Ctrl+Alt+W)·Win+M에도 위젯은 남게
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
// ---------- 내 시간표 (직접 입력) ----------
const MY_DAYS = ['월', '화', '수', '목', '금'];
function myTt() {
  const t = settings.myTimetable;
  const periods = Math.max(1, Math.min(10, Number(t?.periods) || 7));
  const cells = [];
  for (let p = 0; p < periods; p++) {
    cells.push(MY_DAYS.map((_, d) => String(t?.cells?.[p]?.[d] ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)));
  }
  return { periods, cells };
}
const myTtEmpty = () => myTt().cells.every((row) => row.every((c) => !c));
const myCell = (s) => {
  const i = s.indexOf(' ');
  return i < 0 ? { subject: s, sub: '' } : { subject: s.slice(0, i), sub: s.slice(i + 1).trim() };
};
function mondayOfThisWeek() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
const ymdStr = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
// 시간표 위젯이 컴시간 결과와 같은 모양으로 그릴 수 있게 맞춤 (매주 같은 시간표, 이번 주만)
function myTimetableData() {
  const { periods, cells } = myTt();
  const mon = mondayOfThisWeek();
  const days = MY_DAYS.map((_, i) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + i);
    return { date: ymdStr(d), off: false };
  });
  return {
    days,
    periods,
    cells: cells.map((row) => row.map((s) => (s ? [myCell(s)] : []))),
    week: { monday: ymdStr(mon), index: 0 },
    weekIndexes: [0],
    empty: myTtEmpty(),
  };
}
function myTimetableText() {
  const { periods, cells } = myTt();
  const lines = ['(내 시간표 · 직접 입력 · 매주 같은 시간표)'];
  const classes = new Set();
  for (let p = 0; p < periods; p++) {
    const cols = cells[p].map((s, d) => {
      if (s) for (const c of myCell(s).sub.split(',')) classes.add(c.trim());
      return MY_DAYS[d] + ' ' + (s || '-');
    });
    lines.push((p + 1) + '교시 | ' + cols.join(' | '));
  }
  const cls = [...classes].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  if (cls.length) lines.push('가르치는 반: ' + cls.join(', '));
  return lines.join('\n');
}
function comciganOptions() {
  try {
    return { ...comcigan.options(settings.ttDataDir), my: !myTtEmpty() };
  } catch (e) {
    if (String(e?.message) !== 'NO_COMCIGAN') throw e;
    return { dir: null, teachers: [], classes: [], noComcigan: true, my: !myTtEmpty() }; // 알리미가 없어도 내 시간표는 쓸 수 있음
  }
}

// ---------- 수업 시간 (교시별 시작 시각, 요일마다) · 수업 알림 ----------
// 알림에 쓸 시간표: 설정에서 고른 것 → (자동) 시간표 창에서 고른 교사 → 쪽지 AI에서 고른 교사 → 내 시간표
function bellSource() {
  const src = settings.bell.source;
  if (src === 'my') return { mode: 'my' };
  if (src.startsWith('teacher:')) return { mode: 'teacher', target: src.slice(8) };
  const w = settings.ttWindows.find((c) => c.mode === 'teacher' && c.target != null);
  if (w) return { mode: 'teacher', target: String(w.target) };
  const t = settings.messenger?.profile?.ttTeacher;
  if (t && t !== 'my') return { mode: 'teacher', target: String(t) };
  return { mode: 'my' };
}
// 오늘(date) d요일 p교시 수업 [{subject, sub}] — 시간표가 이번 주 것이 아니거나 휴일이면 null
function lessonAt(date, d, p) {
  const src = bellSource();
  let tt;
  if (src.mode === 'my') {
    if (myTtEmpty()) return null;
    tt = myTimetableData();
  } else {
    try {
      tt = comcigan.timetable(src, null, settings.ttDataDir);
    } catch {
      return null;
    }
  }
  const day = tt.days[d];
  if (!day || day.date !== date || day.off) return null;
  return tt.cells[p]?.[d] || [];
}
const hasLessonSource = () => (bellSource().mode === 'my' ? !myTtEmpty() : !!comcigan.findDataDir(settings.ttDataDir));
// 시간표 위젯용: 요일별 교시 [{p, s, e}|null] (분 단위)
const bellView = () => ({
  has: bellLib.hasBell(settings.bell),
  days: [0, 1, 2, 3, 4].map((d) => bellLib.daySchedule(settings.bell, d)),
});
function setBell(data) {
  const b = data && typeof data === 'object' ? data : {};
  settings.bell = bellLib.normBell({ ...settings.bell, ...b });
  saveSettings();
  for (const w of ttWins.values()) w.webContents.send('tt-changed'); // 시간표 창의 "지금 수업" 표시 갱신
  return settings.bell;
}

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
    minimizable: false, // 바탕화면 보기(Ctrl+Alt+W)·Win+M에도 위젯은 남게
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

// ---------- roster window (명렬표) ----------
// 학생 명단(개인정보)은 이 PC의 userData\roster.json 에만 저장한다.
let rosterWin = null;
const rosterAlive = () => rosterWin && !rosterWin.isDestroyed();
const rosterFile = () => path.join(app.getPath('userData'), 'roster.json');

function loadRoster() {
  return readJsonSafe(rosterFile()) || { title: '', students: [], checkDate: '' };
}

function saveRoster(data) {
  const clean = {
    title: String(data?.title || '').slice(0, 50),
    checkDate: String(data?.checkDate || ''),
    students: (Array.isArray(data?.students) ? data.students : []).slice(0, 500).map((s) => ({
      no: String(s?.no || '').slice(0, 20),
      name: String(s?.name || '').slice(0, 40),
      checked: !!s?.checked,
    })),
  };
  writeJsonSafe(rosterFile(), clean);
  if (rosterAlive()) rosterWin.webContents.send('roster-changed'); // 설정에서 고치면 명렬표 창에 바로 반영
}

function createRosterWindow() {
  let b = settings.roster.bounds;
  if (!b || !boundsVisible(b)) {
    const wa = screen.getPrimaryDisplay().workArea;
    b = { width: 260, height: 480, x: wa.x + wa.width - 960, y: wa.y + 20 };
  }
  rosterWin = new BrowserWindow({
    ...b,
    minimizable: false, // 바탕화면 보기(Ctrl+Alt+W)·Win+M에도 위젯은 남게
    minWidth: 200,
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
  rosterWin.loadFile(path.join(__dirname, 'renderer', 'roster.html'));
  rosterWin.once('ready-to-show', () => rosterWin.showInactive());
  const remember = () => {
    if (rosterAlive() && !rosterWin.isMinimized()) {
      settings.roster.bounds = rosterWin.getBounds();
      saveSettings();
    }
  };
  rosterWin.on('moved', remember);
  rosterWin.on('resized', remember);
  rosterWin.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      hideRoster();
    }
  });
  rosterWin.on('closed', () => (rosterWin = null));
}

function showRoster() {
  if (!rosterAlive()) createRosterWindow();
  else {
    rosterWin.show();
    rosterWin.focus();
  }
  settings.roster.open = true;
  saveSettings();
  prefsChanged();
}

function hideRoster() {
  if (rosterAlive()) rosterWin.hide();
  settings.roster.open = false;
  saveSettings();
  prefsChanged();
}

// ---------- calendar window (NEIS 학사일정) ----------
// 학교는 급식 창과 같은 settings.meal.school 을 쓴다.
// 일정은 월 단위로 userData\calendar-cache.json 에 저장 → 12시간마다 갱신, 오프라인이면 저장본 표시
let calWin = null;
const calAlive = () => calWin && !calWin.isDestroyed();
const CAL_TTL = 12 * 60 * 60 * 1000;
const calCacheFile = () => path.join(app.getPath('userData'), 'calendar-cache.json');
let calCache = null;
const calInflight = new Map();

function loadCalCache() {
  if (!calCache) {
    calCache = readJsonSafe(calCacheFile()) || {};
  }
  return calCache;
}

function saveCalCache() {
  const keys = Object.keys(calCache);
  if (keys.length > 48) {
    keys.sort((a, b) => calCache[a].fetchedAt - calCache[b].fetchedAt);
    for (const k of keys.slice(0, keys.length - 48)) delete calCache[k];
  }
  try {
    writeJsonSafe(calCacheFile(), calCache, false);
  } catch {}
}

// ym: 'YYYYMM' → { events, fetchedAt, stale, error }
async function calMonth(ym, force) {
  const s = settings.meal.school;
  if (!s) throw new Error('학교를 먼저 선택해 주세요');
  if (!/^\d{6}$/.test(ym)) throw new Error('잘못된 월');
  const key = `${s.officeCode}-${s.schoolCode}:${ym}`;
  const cache = loadCalCache();
  const c = cache[key];
  if (c && !force && Date.now() - c.fetchedAt < CAL_TTL) return { ...c, stale: false };
  try {
    if (!calInflight.has(key)) {
      const last = new Date(+ym.slice(0, 4), +ym.slice(4, 6), 0).getDate();
      calInflight.set(key, neis.getSchedule(s.officeCode, s.schoolCode, ym + '01', ym + String(last), settings.meal.apiKey)
        .finally(() => calInflight.delete(key)));
    }
    const events = await calInflight.get(key);
    cache[key] = { events, fetchedAt: Date.now() };
    saveCalCache();
    return { ...cache[key], stale: false };
  } catch (e) {
    if (!c) throw e;
    const offline = e.name === 'TimeoutError' || /fetch failed|net::ERR_/.test(e.message);
    return { ...c, stale: true, error: offline ? '인터넷 연결 없음' : String(e.message || e) };
  }
}

// 보기별 기본 창 크기 (사용자가 늘리거나 줄이면 그 보기 크기로 기억)
const CAL_SIZES = { day: { width: 250, height: 260 }, week: { width: 520, height: 250 }, month: { width: 520, height: 540 } };
const calSize = (view) => ({ ...CAL_SIZES[view], ...(settings.calendar.sizes?.[view] || {}) });

function calDefaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const s = calSize(settings.calendar.view || 'month');
  return { ...s, x: wa.x + wa.width - 1020, y: wa.y + 20 };
}

let calResizing = false; // 보기 전환으로 크기를 바꾸는 중에는 그 크기를 "사용자 크기"로 저장하지 않음
function resizeCalForView() {
  if (!calAlive()) return;
  const b = calWin.getBounds();
  const s = calSize(settings.calendar.view);
  // 화면 밖으로 나가지 않게 (오른쪽·아래 끝 기준으로 당김)
  const wa = screen.getDisplayMatching(b).workArea;
  const x = Math.min(b.x, wa.x + wa.width - s.width);
  const y = Math.min(b.y, wa.y + wa.height - s.height);
  calResizing = true;
  calWin.setBounds({ x: Math.max(wa.x, x), y: Math.max(wa.y, y), ...s });
  setTimeout(() => (calResizing = false), 400);
  settings.calendar.bounds = calWin.getBounds();
  saveSettings();
}

function createCalWindow() {
  let b = settings.calendar.bounds;
  if (!b || !boundsVisible(b)) b = calDefaultBounds();
  calWin = new BrowserWindow({
    ...b,
    minimizable: false, // 바탕화면 보기(Ctrl+Alt+W)·Win+M에도 위젯은 남게
    minWidth: 200,
    minHeight: 180,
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
  calWin.loadFile(path.join(__dirname, 'renderer', 'calendar.html'));
  calWin.once('ready-to-show', () => calWin.showInactive());
  const remember = () => {
    if (calAlive() && !calWin.isMinimized()) {
      settings.calendar.bounds = calWin.getBounds();
      saveSettings();
    }
  };
  calWin.on('moved', remember);
  calWin.on('resized', () => {
    remember();
    // 사용자가 직접 크기를 바꾸면 지금 보기의 크기로 기억
    if (!calResizing && calAlive()) {
      const { width, height } = calWin.getBounds();
      settings.calendar.sizes = { ...settings.calendar.sizes, [settings.calendar.view]: { width, height } };
      saveSettings();
    }
  });
  calWin.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      hideCal();
    }
  });
  calWin.on('closed', () => (calWin = null));
}

function showCal() {
  if (!calAlive()) createCalWindow();
  else {
    calWin.show();
    calWin.focus();
  }
  settings.calendar.open = true;
  saveSettings();
  prefsChanged();
}

function hideCal() {
  if (calAlive()) calWin.hide();
  settings.calendar.open = false;
  saveSettings();
  prefsChanged();
}

function sendToCal(channel, ...args) {
  if (calAlive() && !calWin.webContents.isLoading()) calWin.webContents.send(channel, ...args);
}

const calSettingsView = () => ({
  school: settings.meal.school,
  alwaysOnTop: settings.alwaysOnTop,
  view: settings.calendar.view,
  showNeis: settings.calendar.showNeis,
  monthStyle: settings.calendar.monthStyle,
  dday: settings.calendar.dday,
  ddayAuto: settings.calendar.ddayAuto,
  weekStart: settings.calendar.weekStart === 'sun' ? 'sun' : 'mon',
  gcal: gcalView(),
});

// ---------- 내 일정 (이 PC에 저장: userData\calendar-events.json, Google 캘린더 연동 시 서로 맞춤) ----------
// 일정 { id, title, start:'YYYY-MM-DD', end:'YYYY-MM-DD'(포함), time: {start:'HH:MM', end:'HH:MM'}|null(하루 종일),
//        color, memo, dday(D-day로 보기), createdAt, updatedAt, deleted?, googleId?, … (연동 칸은 gcalSync.js 참고) }
// 삭제는 deleted 표시로 남겨 두었다가 Google에서도 지운 뒤 정리.
const CAL_COLORS = ['blue', 'green', 'red', 'orange', 'yellow', 'teal', 'purple', 'gray'];
const calEventsFile = () => path.join(app.getPath('userData'), 'calendar-events.json');
let calEvents = null;

function loadCalEvents() {
  if (!calEvents) {
    const d = readJsonSafe(calEventsFile());
    calEvents = Array.isArray(d?.events) ? d.events : [];
  }
  return calEvents;
}

function saveCalEvents() {
  // 지운 일정 표시는 90일 지나면 정리
  const old = Date.now() - 90 * 86400000;
  calEvents = calEvents.filter((e) => !e.deleted || e.updatedAt > old);
  writeJsonSafe(calEventsFile(), { version: 1, events: calEvents });
}

const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

function calEventSave(ev) {
  const list = loadCalEvents();
  const title = String(ev?.title || '').trim().slice(0, 200);
  if (!title) throw new Error('제목을 입력해 주세요');
  if (!isDay(ev.start)) throw new Error('시작일이 올바르지 않아요');
  let end = isDay(ev.end) ? ev.end : ev.start;
  if (end < ev.start) end = ev.start;
  const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const now = Date.now();
  const clean = {
    title,
    start: ev.start,
    end,
    time: isTime(ev.time?.start) ? { start: ev.time.start, end: isTime(ev.time.end) ? ev.time.end : '' } : null,
    color: CAL_COLORS.includes(ev.color) ? ev.color : 'blue',
    memo: String(ev.memo || '').slice(0, 2000),
    dday: !!ev.dday,
    updatedAt: now,
  };
  const cur = ev.id && list.find((e) => e.id === ev.id);
  if (cur) {
    Object.assign(cur, clean);
    saveCalEvents();
    gcalSoon();
    return cur;
  }
  const item = { id: require('crypto').randomUUID(), ...clean, createdAt: now, googleId: null };
  list.push(item);
  saveCalEvents();
  gcalSoon();
  return item;
}

function calEventDelete(id) {
  const cur = loadCalEvents().find((e) => e.id === id);
  if (!cur) return;
  Object.assign(cur, { deleted: true, updatedAt: Date.now() });
  saveCalEvents();
  gcalSoon();
}

// ---------- Google 캘린더 연동 (내 일정 ↔ 기본 캘린더, 규칙은 gcalSync.js) ----------
// 5분마다 + 일정을 고치면 3초 뒤 + 캘린더 창을 볼 때(1분에 한 번까지) 맞춘다.
let gcalBusy = null;
let gcalSoonTimer = null;
const gcalView = () => ({
  enabled: !!settings.gcal?.enabled,
  last: settings.gcal?.last || null,
  busy: !!gcalBusy,
  loggedIn: auth.isLoggedIn(),
});
function gcalChanged() {
  const v = gcalView();
  settingsSend('cal-gcal-changed', v);
  sendToCal('cal-gcal-changed', v);
}
async function gcalRun() {
  try {
    const r = await gcalSync.syncEvents({
      events: loadCalEvents(),
      api: gcalApi,
      now: new Date(),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul',
      newId: () => require('crypto').randomUUID(),
      pause: 120,
    });
    if (!settings.gcal.enabled) return; // 맞추는 사이에 연결을 끊음
    if (r.remove.size || r.add.length) calEvents = loadCalEvents().filter((e) => !r.remove.has(e.id)).concat(r.add);
    saveCalEvents();
    settings.gcal.last = { at: new Date().toISOString(), ok: true, stats: r.stats };
    if (r.remove.size || r.add.length || r.stats.updated || r.stats.failed) sendToCal('cal-events-changed');
  } catch (e) {
    if (!settings.gcal.enabled) return;
    settings.gcal.last = { at: new Date().toISOString(), ok: false, error: gcalApi.friendlyError(e) };
  }
  saveSettings();
}
function gcalSyncNow() {
  if (!settings.gcal.enabled || !auth.isLoggedIn()) return Promise.resolve(gcalView());
  if (gcalBusy) return gcalBusy;
  gcalBusy = gcalRun()
    .catch(() => {})
    .then(() => {
      gcalBusy = null;
      gcalChanged();
      return gcalView();
    });
  gcalChanged(); // "동기화 중" 표시
  return gcalBusy;
}
function gcalSoon(ms = 3000) {
  if (!settings.gcal?.enabled) return;
  clearTimeout(gcalSoonTimer);
  gcalSoonTimer = setTimeout(gcalSyncNow, ms);
}
// 캘린더 창을 다시 볼 때: 마지막 동기화가 1분보다 오래됐으면
function gcalPoke() {
  const at = settings.gcal?.last?.at ? Date.parse(settings.gcal.last.at) : 0;
  if (Date.now() - at > 60 * 1000) gcalSyncNow();
}
async function gcalConnect() {
  await auth.login({ calendar: true }); // 구글 화면이 다시 뜸 (할 일 권한 + 캘린더 권한)
  buildTrayMenu();
  win?.webContents.send('auth-changed');
  if (!auth.hasScope('calendar')) {
    throw new Error('캘린더 권한이 체크되지 않았어요. 다시 「연결하기」를 누르고, 구글 화면에서 캘린더 항목에 체크해 주세요.');
  }
  settings.gcal = { enabled: true, last: null };
  saveSettings();
  gcalChanged();
  gcalSyncNow();
  return gcalView();
}
// 연결 끊기: Google에서 가져온 일정은 위젯에서 빼고, 위젯에서 만든 일정은 남기되 연결 정보만 뗌 (다시 연결하면 같은 일정끼리 짝지음)
function gcalDisconnect() {
  settings.gcal = { enabled: false, last: null };
  calEvents = loadCalEvents()
    .filter((e) => e.origin !== 'google' && !(e.deleted && e.googleId))
    .map((e) => backup.unlinkEvent(e));
  saveCalEvents();
  saveSettings();
  sendToCal('cal-events-changed');
  gcalChanged();
  return gcalView();
}

// ---------- 알림 (수업 시작 전 · 할 일 마감) — 계산은 reminders.js, 띄우기는 notifier.js ----------
function showTasksWindow() {
  if (!win) return;
  win.show();
  win.focus();
}
function showTimetableWindows() {
  if (!settings.ttEnabled || !settings.ttWindows.length) return setTimetableEnabled(true);
  for (const c of settings.ttWindows) {
    const w = ttWins.get(c.id);
    if (w && !w.isDestroyed()) {
      w.showInactive();
      w.moveTop();
    } else openTimetable(c);
  }
}
async function isSchoolHoliday(date) {
  if (!settings.meal.school) return false;
  const m = await calMonth(date.slice(0, 4) + date.slice(5, 7), false);
  const ds = date.replace(/-/g, '');
  return (m.events || []).some((e) => e.date === ds && e.holiday);
}
async function fetchAllTasks() {
  const out = [];
  for (const l of await api.listTaskLists()) out.push({ listId: l.id, tasks: await api.listTasks(l.id, false) });
  return out;
}
const reminders = createReminders({
  getSettings: () => settings,
  saveSettings: () => saveSettings(),
  notify: (n) => notifier.show(n),
  lessonAt,
  hasTimetable: hasLessonSource,
  isHoliday: isSchoolHoliday,
  loggedIn: () => tasksReady(),
  fetchAllTasks,
  openTasks: showTasksWindow,
  openTimetable: showTimetableWindows,
});

// ---------- 백업 (설정·명렬표·내 일정 → 파일 하나, PC를 바꿀 때) ----------
function backupNow() {
  return backup.makeBackup({ settings, roster: loadRoster(), events: loadCalEvents(), localTasks: readJsonSafe(localTasksFile()), version: app.getVersion() });
}
async function backupExport() {
  const { dialog } = require('electron');
  const d = new Date();
  const name = `학교위젯-백업-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  const r = await dialog.showSaveDialog(settingsWin || win, {
    title: '백업 파일 만들기',
    defaultPath: path.join(app.getPath('desktop'), name),
    filters: [{ name: '학교 위젯 백업', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, JSON.stringify(backupNow(), null, 2));
  return r.filePath;
}
async function backupImport() {
  const { dialog } = require('electron');
  const parent = settingsWin || win;
  const r = await dialog.showOpenDialog(parent, {
    title: '백업 불러오기',
    properties: ['openFile'],
    filters: [{ name: '학교 위젯 백업', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  let data;
  try {
    data = backup.readBackup(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')));
  } catch (e) {
    throw new Error(e instanceof SyntaxError ? '파일을 읽을 수 없어요 (백업 파일이 맞는지 확인해 주세요)' : e.message);
  }
  const when = data.createdAt ? new Date(data.createdAt).toLocaleString('ko-KR') : '';
  const ok = await dialog.showMessageBox(parent, {
    type: 'question',
    buttons: ['불러오기', '취소'],
    defaultId: 0,
    cancelId: 1,
    title: '백업 불러오기',
    message: `${when ? when + '에 만든 ' : ''}백업으로 바꿀까요?`,
    detail: '지금 설정·명렬표·내 일정이 백업 내용으로 바뀌고, 위젯이 다시 시작돼요.',
  });
  if (ok.response !== 0) return null;
  // 혹시 몰라 지금 상태를 먼저 저장해 둠 (userData\백업-불러오기-전.json)
  try {
    writeJsonSafe(path.join(app.getPath('userData'), '백업-불러오기-전.json'), backupNow());
  } catch {}
  const keep = { lastSeenVersion: settings.lastSeenVersion, cliPath: settings.messenger?.cliPath || {} };
  const s = { ...defaults, ...data.settings, lastSeenVersion: keep.lastSeenVersion, notifySent: null, gcal: null, setupDone: true };
  s.messenger = { ...(data.settings.messenger || {}), cliPath: keep.cliPath, aiSig: '', aiLast: null, last: null };
  // 이 PC에 없는 쪽지 폴더(다른 드라이브 등)는 기본 폴더로
  if (s.messenger.dir && !fs.existsSync(path.dirname(s.messenger.dir))) s.messenger.dir = null;
  writeJsonSafe(settingsFile(), s);
  loadSettings();
  if (data.roster) saveRoster(data.roster);
  if (data.localTasks) writeJsonSafe(localTasksFile(), data.localTasks); // 다시 시작하면서 읽음
  if (data.events) {
    calEvents = data.events;
    saveCalEvents();
  }
  saveSettingsNow();
  setTimeout(() => {
    app.isQuitting = true;
    app.relaunch();
    app.quit();
  }, 300);
  return true;
}

const allWindows = () => [win, mealWin, rosterWin, calWin, settingsWin, setupWin, ...ttWins.values()].filter((w) => w && !w.isDestroyed());

// ---------- "Made by 우라늄" 문구: 보이는 위젯 중 가장 넓은 창 하나의 오른쪽 아래에만 ----------
let creditId = null;
function creditOwner() {
  const cands = [win, mealWin, rosterWin, calWin, ...ttWins.values()].filter((w) => w && !w.isDestroyed() && w.isVisible());
  let best = null;
  let bestScore = -1;
  for (const w of cands) {
    const b = w.getBounds();
    const score = b.width * 100000 + b.width * b.height; // 너비 우선, 같으면 넓이
    if (score > bestScore) { best = w; bestScore = score; }
  }
  return best;
}
function updateCredit() {
  const owner = creditOwner();
  const id = owner ? owner.webContents.id : null;
  if (id === creditId) return;
  creditId = id;
  for (const w of allWindows()) w.webContents.send('credit', w.webContents.id === id);
}
setInterval(updateCredit, 1500);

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
    if (w === settingsWin || w === setupWin) continue; // 설정·처음 설정 창은 고정하지 않음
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

// ---------- 위젯 자동 정렬 (켜 둔 위젯을 화면 오른쪽에 겹치지 않게 나란히, 크기는 그대로) ----------
function arrangeWidgets() {
  const items = [];
  const add = (id, w) => {
    if (!w || w.isDestroyed() || !w.isVisible()) return;
    const b = w.getBounds();
    items.push({ id, w, width: b.width, height: b.height });
  };
  add('tasks', win);
  add('cal', calWin);
  for (const [id, w] of ttWins) add('tt:' + id, w);
  add('meal', mealWin);
  add('roster', rosterWin);
  if (!items.length) return { count: 0, overflow: false };
  const { placed, overflow } = layout.arrange(items, screen.getPrimaryDisplay().workArea);
  calResizing = true; // 캘린더 크기를 사용자가 바꾼 것으로 오해해 저장하지 않게
  for (const p of placed) {
    const it = items.find((i) => i.id === p.id);
    it.w.setBounds({ x: p.x, y: p.y, width: p.width, height: p.height });
    const b = it.w.getBounds();
    if (p.id === 'tasks') settings.bounds = b;
    else if (p.id === 'cal') settings.calendar.bounds = b;
    else if (p.id === 'meal') settings.meal.bounds = b;
    else if (p.id === 'roster') settings.roster.bounds = b;
    else if (p.id.startsWith('tt:')) {
      const c = ttConf(p.id.slice(3));
      if (c) c.bounds = b;
    }
  }
  setTimeout(() => (calResizing = false), 400);
  saveSettings();
  return { count: placed.length, overflow };
}

// ---------- 처음 설치 안내 (학교 → Google 로그인 → 쓸 위젯 고르기) ----------
let setupWin = null;
function openSetup() {
  if (setupWin && !setupWin.isDestroyed()) {
    setupWin.show();
    setupWin.focus();
    return;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(520, wa.width), h = Math.min(600, wa.height);
  setupWin = new BrowserWindow({
    width: w,
    height: h,
    x: wa.x + Math.round((wa.width - w) / 2),
    y: wa.y + Math.round((wa.height - h) / 2),
    minWidth: 440,
    minHeight: 480,
    title: '학교 위젯 처음 설정',
    autoHideMenuBar: true,
    maximizable: false,
    backgroundColor: effectiveTheme() === 'dark' ? '#1e1e1e' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  setupWin.setMenuBarVisibility(false);
  setupWin.loadFile(path.join(__dirname, 'renderer', 'setup.html'));
  setupWin.on('closed', () => {
    setupWin = null;
    // 중간에 닫아도 다음 실행 때 다시 뜨지 않게 (설정 > 고급에서 다시 볼 수 있음)
    if (!app.isQuitting && !settings.setupDone) {
      settings.setupDone = true;
      saveSettings();
    }
  });
}

function setupState() {
  return {
    school: settings.meal.school ? { name: settings.meal.school.name, office: settings.meal.school.office || '' } : null,
    hasCredentials: !!auth.loadCredentials(),
    loggedIn: auth.isLoggedIn(),
    taskSource: taskIsLocal() ? 'local' : 'google',
    widgets: { meal: settings.meal.open, calendar: settings.calendar.open, roster: settings.roster.open, timetable: ttOn() },
  };
}

// 고른 위젯을 켜고 끈 뒤, 새로 켠 것이 있으면 겹치지 않게 정렬
function finishSetup(want) {
  const cur = setupState().widgets;
  let opened = false;
  for (const name of ['meal', 'calendar', 'roster', 'timetable']) {
    const on = !!want?.[name];
    if (on === cur[name]) continue;
    if (name === 'meal') on ? showMeal() : hideMeal();
    if (name === 'calendar') on ? showCal() : hideCal();
    if (name === 'roster') on ? showRoster() : hideRoster();
    if (name === 'timetable') setTimetableEnabled(on);
    if (on) opened = true;
  }
  settings.setupDone = true;
  saveSettings();
  if (opened) setTimeout(arrangeWidgets, 2000); // 새 창이 뜬 뒤에
  const sw = setupWin;
  setTimeout(() => sw && !sw.isDestroyed() && sw.close(), 100);
}

// ---------- 설정 창 (모든 위젯이 같은 설정 창을 연다) ----------
// 탭 3개(기본 / 위젯별 / 고급). 위젯의 ⚙는 그 위젯 이름(tasks·timetable·meal·calendar·roster·messenger)으로 열어 그 설정만 보여 줌.
// 'common'은 예전 이름(= basic)
let settingsWin = null;
const SETTINGS_TABS = ['basic', 'widgets', 'advanced', 'tasks', 'timetable', 'meal', 'calendar', 'roster', 'messenger'];
function settingsSend(channel, ...args) {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send(channel, ...args);
}
function openSettings(tab = 'basic') {
  if (tab === 'common') tab = 'basic';
  if (!SETTINGS_TABS.includes(tab)) tab = 'basic';
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    settingsSend('settings-tab', tab);
    return;
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(600, wa.width), h = Math.min(680, wa.height);
  settingsWin = new BrowserWindow({
    width: w,
    height: h,
    x: wa.x + Math.round((wa.width - w) / 2),
    y: wa.y + Math.round((wa.height - h) / 2),
    minWidth: 460,
    minHeight: 420,
    title: '학교 위젯 설정',
    autoHideMenuBar: true,
    backgroundColor: effectiveTheme() === 'dark' ? '#1e1e1e' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'), { query: { tab } });
  settingsWin.on('closed', () => (settingsWin = null));
}

// ---------- 업데이트 안내 팝업 (새 버전으로 처음 켰을 때 바뀐 점을 보여 줌, 내용은 src/changelog.json) ----------
let whatsNewWin = null;
function whatsNewNotes(v = app.getVersion()) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(__dirname, 'changelog.json'), 'utf8'));
    return Array.isArray(j[v]) ? j[v].map(String) : [];
  } catch {
    return [];
  }
}
function showWhatsNew() {
  if (whatsNewWin && !whatsNewWin.isDestroyed()) {
    whatsNewWin.focus();
    return;
  }
  if (!whatsNewNotes().length) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(460, wa.width), h = Math.min(430, wa.height);
  whatsNewWin = new BrowserWindow({
    width: w,
    height: h,
    x: wa.x + Math.round((wa.width - w) / 2),
    y: wa.y + Math.round((wa.height - h) / 2),
    title: '업데이트 안내',
    autoHideMenuBar: true,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    backgroundColor: effectiveTheme() === 'dark' ? '#1e1e1e' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  whatsNewWin.setMenuBarVisibility(false);
  whatsNewWin.loadFile(path.join(__dirname, 'renderer', 'whatsnew.html'));
  whatsNewWin.on('closed', () => (whatsNewWin = null));
}
function maybeShowWhatsNew() {
  const v = app.getVersion();
  if (settings.lastSeenVersion === v) return;
  settings.lastSeenVersion = v;
  saveSettings();
  setTimeout(showWhatsNew, 3000); // 위젯 창이 먼저 뜬 뒤에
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
  settingsSend('update-status', s);
}

// 학교망에서는 GitHub 응답이 20초 넘게 걸리기도 함 → 45초까지 기다리고, 결과는 항상 알려 줌
let checking = null;
async function checkForUpdates() {
  if (!app.isPackaged || !autoUpdater) return { state: 'dev' };
  if (updateReady || updateStatus.state === 'downloading') return updateStatus;
  if (checking) return checking; // 이미 확인 중이면 그 결과를 같이 기다림
  checking = (async () => {
    setUpdateStatus({ state: 'checking' });
    let timer;
    try {
      const r = await Promise.race([
        autoUpdater.checkForUpdates(),
        new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('TIMEOUT')), 45 * 1000))),
      ]);
      // 이벤트가 오지 않은 경우에도 결과로 판단
      if (updateStatus.state === 'checking') {
        const v = r?.updateInfo?.version;
        if (v && v !== app.getVersion() && r?.isUpdateAvailable !== false) setUpdateStatus({ state: 'downloading', version: v, percent: 0 });
        else setUpdateStatus({ state: 'latest' });
      }
    } catch (e) {
      const msg = String(e?.message || e).split('\n')[0];
      setUpdateStatus({
        state: 'error',
        message: msg === 'TIMEOUT' ? '응답이 너무 늦어요 (인터넷이 느릴 수 있어요)' : msg,
      });
    } finally {
      clearTimeout(timer);
    }
    if (updateStatus.state !== 'downloading') updateStatus = { ...updateStatus, checkedAt: Date.now() };
    settingsSend('update-status', updateStatus);
    return updateStatus;
  })().finally(() => (checking = null));
  return checking;
}

function installUpdate() {
  if (!autoUpdater || !updateReady) return;
  app.isQuitting = true;
  saveSettingsNow();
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
          sendToCal('cal-refresh');
        },
      },
      { label: '⚙ 설정', click: () => openSettings() },
      { label: '🧩 위젯 자동 정렬', click: () => arrangeWidgets() },
      {
        label: `🖥 바탕화면·위젯 보기${desktopKey ? ` (${desktopKeyLabel()})` : ''}`,
        click: () => toggleDesktop(),
      },
      { type: 'separator' },
      {
        label: '🍱 급식',
        type: 'checkbox',
        checked: settings.meal.open,
        click: (item) => (item.checked ? showMeal() : hideMeal()),
      },
      {
        label: '🗓 캘린더 (학사일정)',
        type: 'checkbox',
        checked: settings.calendar.open,
        click: (item) => (item.checked ? showCal() : hideCal()),
      },
      {
        label: '📋 명렬표',
        type: 'checkbox',
        checked: settings.roster.open,
        click: (item) => (item.checked ? showRoster() : hideRoster()),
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
          gcalChanged();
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
  tray.setToolTip('학교 위젯');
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
    // 이 PC에만 저장하는 모드는 credentials.json도 로그인도 필요 없음
    hasCredentials: taskIsLocal() || !!auth.loadCredentials(),
    credentialPaths: auth.credentialCandidates(),
    loggedIn: tasksReady(),
    taskSource: taskIsLocal() ? 'local' : 'google',
    settings,
  })));
  // 할 일 저장 위치 바꾸기 (두 곳의 할 일은 따로 보관되고 서로 옮겨지지 않음)
  ipcMain.handle('set-task-source', wrap(async (src) => {
    if (!['google', 'local'].includes(src) || settings.taskSource === src) return;
    settings.taskSource = src;
    settings.listId = null; // 목록 번호가 서로 다르므로 처음 목록부터
    saveSettings();
    buildTrayMenu();
    win?.webContents.send('auth-changed');
    settingsSend('auth-changed');
    if (settings.messenger.enabled) setTimeout(syncMessenger, 2000);
  }));
  ipcMain.handle('login', wrap(async () => {
    await auth.login({ calendar: !!settings.gcal?.enabled }); // 캘린더를 연동 중이면 캘린더 권한도 함께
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
  // 목록(탭)마다 남은 할 일 수와 기한이 지난 수 — 위젯 위쪽 탭의 동그라미 숫자
  ipcMain.handle('list-counts', wrap(async () => {
    const today = ymdStr(new Date());
    const out = {};
    await Promise.all((await api.listTaskLists()).map(async (l) => {
      const ts = await api.listTasks(l.id, false);
      out[l.id] = { n: ts.length, late: ts.filter((t) => t.due && String(t.due).slice(0, 10) < today).length };
    }));
    return out;
  }));
  ipcMain.handle('tasks', wrap((listId, showCompleted) => api.listTasks(listId, showCompleted)));
  ipcMain.handle('add', wrap((listId, task) => api.addTask(listId, task)));
  ipcMain.handle('list-add', wrap((title) => api.addTaskList(String(title || '').trim().slice(0, 255))));
  ipcMain.handle('list-rename', wrap((id, title) => api.renameTaskList(id, String(title || '').trim().slice(0, 255))));
  ipcMain.handle('list-delete', wrap((id) => api.deleteTaskList(id)));
  ipcMain.handle('update', wrap((listId, id, patch) => api.updateTask(listId, id, patch)));
  ipcMain.handle('delete', wrap((listId, id) => api.deleteTask(listId, id)));
  ipcMain.handle('clear-completed', wrap((listId) => api.clearCompleted(listId)));
  // 할 일 마감 알림: 할 일 창이 받은 목록을 알려 줌 + 알림 설정
  ipcMain.on('tasks-seen', (_e, listId, tasks) => reminders.seen(listId, tasks));
  ipcMain.handle('task-notify-get', wrap(async () => ({ ...settings.taskNotify, leads: TASK_LEADS })));
  ipcMain.handle('task-notify-set', wrap(async (patch) => {
    settings.taskNotify = normTaskNotify({ ...settings.taskNotify, ...(patch && typeof patch === 'object' ? patch : {}) });
    saveSettings();
    return { ...settings.taskNotify, leads: TASK_LEADS };
  }));
  ipcMain.handle('notice-test', wrap(async () =>
    notifier.show({ title: '🔔 알림 시험', body: '수업·할 일 마감 알림이 이렇게 보여요.', onClick: showTasksWindow })));
  ipcMain.on('notice-click', (_e, id, run) => notifier.popupClicked(id, !!run));
  // 백업
  ipcMain.handle('backup-export', wrap(() => backupExport()));
  ipcMain.handle('backup-import', wrap(() => backupImport()));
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
  ipcMain.handle('tt-options', wrap(async () => comciganOptions()));
  ipcMain.handle('tt-get', wrap(async (sel, weekIndex) =>
    sel?.mode === 'my' ? myTimetableData() : comcigan.timetable(sel, weekIndex, settings.ttDataDir)));
  ipcMain.handle('my-tt-get', wrap(async () => myTt()));
  ipcMain.handle('my-tt-set', wrap(async (data) => {
    settings.myTimetable = { periods: data?.periods, cells: data?.cells };
    settings.myTimetable = myTt(); // 다듬어서 저장
    saveSettings();
    for (const w of ttWins.values()) w.webContents.send('tt-changed');
    return myTt();
  }));
  // 수업 시간(교시별 시작 시각) · 수업 알림
  ipcMain.handle('tt-bell', wrap(async () => bellView()));
  ipcMain.handle('tt-bell-get', wrap(async () => {
    let teachers = [];
    try {
      teachers = comciganOptions().teachers;
    } catch {}
    return { ...settings.bell, teachers, myEmpty: myTtEmpty(), leads: bellLib.LEADS };
  }));
  ipcMain.handle('tt-bell-set', wrap(async (data) => setBell(data)));
  ipcMain.on('tt-close', (_e, id) => closeTimetable(id));
  ipcMain.handle('pinned', wrap(async () => settings.alwaysOnTop));

  // 급식
  ipcMain.handle('meal-toggle', wrap(async () => toggleMeal()));
  ipcMain.handle('meal-settings', wrap(async () => mealSettingsView()));
  ipcMain.handle('meal-set-setting', wrap(async (key, value) => {
    if (['school', 'showAllergy', 'apiKey'].includes(key)) {
      settings.meal[key] = value;
      saveSettings();
      if (key === 'school') {
        buildTrayMenu();
        sendToCal('cal-settings-changed', calSettingsView());
      }
    }
  }));
  ipcMain.handle('meal-search-school', wrap((name) => neis.searchSchool(name, settings.meal.apiKey)));
  ipcMain.handle('meal-meals', wrap((date) => {
    const s = settings.meal.school;
    if (!s) throw new Error('학교를 먼저 선택해 주세요');
    return neis.getMeals(s.officeCode, s.schoolCode, date, settings.meal.apiKey);
  }));
  ipcMain.on('meal-hide', () => hideMeal());

  // 학사일정
  ipcMain.handle('cal-settings', wrap(async () => calSettingsView()));
  ipcMain.handle('cal-month', wrap((ym, force) => calMonth(String(ym), !!force)));
  ipcMain.handle('cal-set-setting', wrap(async (key, value) => {
    if (key === 'view' && ['month', 'week', 'day'].includes(value)) {
      settings.calendar.view = value;
      resizeCalForView(); // 보기마다 창 크기 바꾸기 (일간 작게, 주간 넓고 낮게, 월간 크게)
    } else if (key === 'showNeis') settings.calendar.showNeis = !!value;
    else if (key === 'monthStyle' && ['text', 'line'].includes(value)) settings.calendar.monthStyle = value;
    else if (key === 'dday' || key === 'ddayAuto') settings.calendar[key] = !!value;
    else if (key === 'weekStart' && ['mon', 'sun'].includes(value)) settings.calendar.weekStart = value; // 한 주의 시작 요일
    else return;
    saveSettings();
    if (key === 'dday' || key === 'ddayAuto' || key === 'weekStart') {
      sendToCal('cal-settings-changed', calSettingsView());
      settingsSend('cal-settings-changed', calSettingsView());
    }
  }));
  // Google 캘린더 연동
  ipcMain.handle('cal-gcal-state', wrap(async () => gcalView()));
  ipcMain.handle('cal-gcal-connect', wrap(() => gcalConnect()));
  ipcMain.handle('cal-gcal-sync', wrap(() => gcalSyncNow()));
  ipcMain.handle('cal-gcal-disconnect', wrap(async () => gcalDisconnect()));
  ipcMain.on('cal-gcal-poke', () => gcalPoke());
  ipcMain.handle('cal-events', wrap(async () => loadCalEvents().filter((e) => !e.deleted)));
  ipcMain.handle('cal-event-save', wrap(async (ev) => calEventSave(ev)));
  ipcMain.handle('cal-event-delete', wrap(async (id) => calEventDelete(String(id))));
  ipcMain.handle('cal-search-school', wrap((name) => neis.searchSchool(name, settings.meal.apiKey)));
  ipcMain.handle('cal-set-school', wrap(async (school) => {
    settings.meal.school = school; // 급식 창과 같은 학교
    saveSettings();
    buildTrayMenu();
    sendToMeal('meal-settings-changed', mealSettingsView());
    sendToCal('cal-settings-changed', calSettingsView());
  }));
  ipcMain.on('cal-hide', () => hideCal());

  // 명렬표
  ipcMain.handle('roster-load', wrap(async () => ({ ...loadRoster(), alwaysOnTop: settings.alwaysOnTop })));
  ipcMain.handle('roster-save', wrap(async (data) => saveRoster(data)));
  ipcMain.on('roster-hide', () => hideRoster());
  // 엑셀 양식(.xlsx) 저장: 학번·이름 칸 + 지금 명단(있으면)
  ipcMain.handle('roster-template', wrap(async () => {
    const { dialog } = require('electron');
    const r = await dialog.showSaveDialog(rosterWin || win, {
      title: '명렬표 엑셀 양식 저장',
      defaultPath: path.join(app.getPath('desktop'), '명렬표_양식.xlsx'),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (r.canceled || !r.filePath) return null;
    const cur = loadRoster().students || [];
    const rows = [['학번', '이름', '사용법: 학번·이름을 채운 뒤 두 칸을 함께 복사(Ctrl+C) → 명렬표 ✎ → 붙여넣기']];
    for (const s of cur) rows.push([s.no || '', s.name || '']);
    require('./xlsx').writeXlsx(r.filePath, { sheetName: '명렬표', rows, widths: [10, 14, 70] });
    require('electron').shell.openPath(r.filePath);
    return r.filePath;
  }));

  // 설정
  ipcMain.handle('theme', () => effectiveTheme());
  ipcMain.handle('opacity', () => clampOpacity(settings.opacity));
  ipcMain.handle('font', () => fontCss());
  ipcMain.handle('fonts', wrap(async () => ({
    current: FONTS[settings.font] ? settings.font : 'suite',
    list: Object.entries(FONTS).map(([key, f]) => ({ key, label: f.label, css: f.css })),
  })));
  ipcMain.handle('set-font', wrap(async (key) => {
    if (!FONTS[key]) return;
    settings.font = key;
    saveSettings();
    for (const w of allWindows()) w.webContents.send('font-changed', fontCss());
  }));
  ipcMain.handle('whats-new', wrap(async () => ({ version: app.getVersion(), notes: whatsNewNotes() })));
  ipcMain.handle('show-whats-new', wrap(async () => showWhatsNew()));
  ipcMain.handle('credit-me', (e) => e.sender.id === creditId);
  ipcMain.handle('open-settings-window', wrap(async (tab) => openSettings(String(tab || 'basic'))));
  // 처음 설치 안내 · 위젯 자동 정렬
  ipcMain.handle('setup-state', wrap(async () => setupState()));
  ipcMain.handle('setup-finish', wrap(async (want) => finishSetup(want)));
  ipcMain.handle('show-setup', wrap(async () => openSetup()));
  ipcMain.handle('arrange-widgets', wrap(async () => arrangeWidgets()));
  ipcMain.handle('prefs', wrap(async () => ({
    theme: settings.theme,
    opacity: settings.opacity,
    alwaysOnTop: settings.alwaysOnTop,
    autoStart: isAutoStart(),
    mealOn: settings.meal.open,
    rosterOn: settings.roster.open,
    calOn: settings.calendar.open,
    ttOn: ttOn(),
    version: app.getVersion(),
  })));
  ipcMain.handle('set-widget', wrap(async (name, on) => {
    if (name === 'meal') on ? showMeal() : hideMeal();
    if (name === 'roster') on ? showRoster() : hideRoster();
    if (name === 'calendar') on ? showCal() : hideCal();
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

  // 📨 메신저 쪽지
  ipcMain.handle('msg-state', wrap(async (force) => { if (force) messenger.clearCliCache(); return msgState(); }));
  ipcMain.handle('msg-set', wrap(async (patch) => {
    const m = settings.messenger;
    if (patch && typeof patch === 'object') {
      if ('tool' in patch && ['claude', 'codex'].includes(patch.tool)) m.tool = patch.tool;
      if ('aiAuto' in patch) m.aiAuto = !!patch.aiAuto;
      if ('autoClean' in patch) m.autoClean = !!patch.autoClean;
      if ('profile' in patch && patch.profile && typeof patch.profile === 'object') {
        const p = {};
        for (const k of ['name', 'homeroom', 'subject', 'duties', 'classes', 'timetable', 'ttTeacher'])
          p[k] = String(patch.profile[k] || '').slice(0, k === 'timetable' ? 3000 : 200);
        m.profile = p;
      }
      if ('enabled' in patch) {
        m.enabled = !!patch.enabled;
        if (m.enabled) startMessenger();
        else stopMessenger();
      }
    }
    saveSettings();
    return msgState();
  }));
  ipcMain.handle('msg-clean', wrap(async () => {
    const r = cleanMessages();
    return { ...r, state: msgState() };
  }));
  ipcMain.handle('msg-copy-prompt', wrap(async () => {
    const { clipboard } = require('electron');
    clipboard.writeText(messenger.buildPrompt(msgDir(), msgProfileForAI(), settings.messenger.tool));
  }));
  // 컴시간 알리미 교사 목록 / 선택한 교사의 이번 주 시간표 글
  ipcMain.handle('msg-teachers', wrap(async () => comciganOptions().teachers));
  ipcMain.handle('msg-tt-text', wrap(async (tid) => teacherTimetableText(tid)));
  ipcMain.handle('msg-open-folder', wrap(async () => {
    const { shell } = require('electron');
    fs.mkdirSync(msgDir(), { recursive: true });
    await shell.openPath(msgDir());
  }));
  ipcMain.handle('msg-sync', wrap(async () => {
    await syncMessenger();
    return msgState();
  }));
  ipcMain.handle('msg-run-ai', wrap(async () => {
    await runMessengerAI(true);
    return msgState();
  }));
  // 자동으로 못 찾을 때: codex.exe / claude.exe 직접 고르기 → 실행 확인 후 저장 (null이면 지움)
  ipcMain.handle('msg-pick-cli', wrap(async (clear) => {
    const m = settings.messenger;
    const tool = m.tool;
    if (clear) {
      m.cliPath = { ...m.cliPath, [tool]: null };
      messenger.setCustomCli(tool, null);
      saveSettings();
      return msgState();
    }
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(win, {
      title: `${tool === 'codex' ? 'codex' : 'claude'} 실행 파일 고르기`,
      properties: ['openFile'],
      filters: [{ name: '실행 파일', extensions: ['exe', 'cmd'] }],
    });
    if (r.canceled || !r.filePaths[0]) return msgState();
    const p = r.filePaths[0];
    const v = messenger.verifyCli(tool, p);
    if (!v) throw new Error(tool === 'codex'
      ? '이 파일은 Codex로 실행되지 않아요. codex.exe를 골라 주세요.'
      : '이 파일은 Claude Code가 아니에요. (Claude 데스크톱 앱의 claude.exe는 쓸 수 없어요)');
    m.cliPath = { ...m.cliPath, [tool]: p };
    messenger.setCustomCli(tool, p);
    saveSettings();
    return msgState();
  }));
  // 설치 — 정해 둔 공식 경로만
  //   Claude Code: winget으로 Anthropic 공식 패키지(Anthropic.ClaudeCode) 바로 설치. winget이 없으면 공식 설치 안내 페이지.
  //   Codex: Microsoft Store의 Codex 앱 페이지를 바로 열기(PFN) → "설치" 한 번.
  ipcMain.handle('msg-open-install', wrap(async (tool) => {
    const { shell } = require('electron');
    if (tool === 'codex') {
      await shell.openExternal('ms-windows-store://pdp/?PFN=OpenAI.Codex_2p2nqsd0c76g0');
      return { opened: 'store' };
    }
    settingsSend('msg-changed'); // "설치 중" 표시
    const r = await messenger.installClaude();
    if (!r.ok && r.error === 'NO_WINGET') {
      await shell.openExternal('https://code.claude.com/docs/en/setup');
      return { opened: 'web' };
    }
    settingsSend('msg-changed');
    if (!r.ok) throw new Error('설치하지 못했어요: ' + r.error);
    return { installed: true };
  }));
  ipcMain.handle('msg-open-login', wrap(async (tool) => {
    if (!messenger.openLogin(tool)) throw new Error('먼저 설치해 주세요');
  }));
}

// ---------- 📨 messenger ----------
const msgDir = () => settings.messenger.dir || path.join(app.getPath('documents'), '쪽지수집');

// 컴시간 알리미에서 고른 교사의 이번 주 시간표를 AI가 읽기 좋은 글로 만든다
function teacherTimetableText(tid) {
  if (tid === 'my') return myTimetableText();
  const opt = comcigan.options(settings.ttDataDir);
  const t = opt.teachers.find((x) => String(x.id) === String(tid));
  if (!t) throw new Error('컴시간 알리미에서 그 교사를 찾을 수 없어요');
  const tt = comcigan.timetable({ mode: 'teacher', target: t.id }, null, settings.ttDataDir);
  const WD = ['월', '화', '수', '목', '금'];
  const md = (s) => { const [, m, d] = s.split('-').map(Number); return `${m}/${d}`; };
  const lines = [`(컴시간 알리미 · ${t.name} 선생님 · 이번 주 ${md(tt.days[0].date)}~${md(tt.days[4].date)})`];
  const classes = new Set();
  for (let p = 0; p < tt.periods; p++) {
    const cols = tt.days.map((day, i) => {
      if (day.off) return `${WD[i]} 휴일`;
      const items = tt.cells[p][i];
      for (const it of items) for (const c of it.sub.split(',')) classes.add(c.trim());
      return `${WD[i]} ${items.length ? items.map((it) => `${it.subject} ${it.sub}`).join('/') : '-'}`;
    });
    lines.push(`${p + 1}교시 | ${cols.join(' | ')}`);
  }
  const cls = [...classes].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  if (cls.length) lines.push(`가르치는 반: ${cls.join(', ')}`);
  return lines.join('\n');
}

// AI에 넘길 내 정보: 교사를 골라 두었으면 시간표를 매번 최신(이번 주)으로 바꿔 넣는다
function msgProfileForAI() {
  const p = { ...settings.messenger.profile };
  if (p.ttTeacher) {
    try {
      p.timetable = teacherTimetableText(p.ttTeacher);
    } catch {} // 알리미 자료가 없으면 저장해 둔 글 사용
  }
  return p;
}
let msgTimer = null;
let msgWatcher = null;
let msgWatchDebounce = null;

function msgState() {
  const m = settings.messenger;
  return {
    enabled: m.enabled,
    dir: msgDir(),
    tool: m.tool,
    profile: m.profile,
    running: messenger.collectorRunning(),
    count: messenger.collectedCount(msgDir()),
    last: m.last,
    loggedIn: tasksReady(),
    aiAuto: m.aiAuto,
    autoClean: m.autoClean,
    cleanLast: m.cleanLast,
    aiLast: m.aiLast,
    aiRunning: messenger.aiRunning(),
    cli: messenger.cliStatus(),
  };
}

// 방법 A: PC에 설치된 Claude Code / Codex를 창 없이 실행해 쪽지를 분류 → 끝나면 Google Tasks로 보내기
// 자동 실행: 평일 8~19시, 2시간 간격, 새 쪽지가 있을 때만
async function runMessengerAI(manual = false) {
  const m = settings.messenger;
  if (!m.enabled || messenger.aiRunning()) return;
  const dir = msgDir();
  const sig = messenger.messagesSignature(dir);
  if (!manual) {
    const now = new Date();
    const day = now.getDay();
    const h = now.getHours();
    if (!m.aiAuto || day === 0 || day === 6 || h < 8 || h >= 19) return;
    if (m.aiLast?.at && now - new Date(m.aiLast.at) < 2 * 60 * 60 * 1000 - 60 * 1000) return;
    if (!sig || sig === m.aiSig) return; // 새 쪽지 없음
  }
  settingsSend('msg-changed'); // "분류 중" 표시
  const prompt = messenger.buildPrompt(dir, msgProfileForAI(), m.tool, true);
  const r = await messenger.runAI(m.tool, dir, prompt);
  m.aiLast = { at: new Date().toISOString(), ...r };
  if (r.ok) m.aiSig = sig;
  saveSettings();
  settingsSend('msg-changed');
  if (r.ok) await syncMessenger();
}

async function syncMessenger() {
  if (!settings.messenger.enabled || !tasksReady()) return;
  try {
    // 저장 위치마다 따로 기록해서, 위치를 바꿔도 쪽지 할 일이 새 곳에 처음부터 정리됨
    const r = await messenger.sync(msgDir(), api, { syncedName: taskIsLocal() ? 'synced-local.json' : 'synced.json' });
    if (r.skipped) return;
    settings.messenger.last = r;
    if (r.added || r.updated || r.moved) win?.webContents.send('refresh');
  } catch (e) {
    settings.messenger.last = { error: String(e.message || e), at: new Date().toISOString() };
  }
  saveSettings();
  settingsSend('msg-changed');
}

// 분류가 끝난 쪽지 중 한 달 지난 것 정리 (저장 공간 절약)
function cleanMessages() {
  const m = settings.messenger;
  const dir = msgDir();
  const before = messenger.messagesSignature(dir);
  const r = messenger.cleanOld(dir, 30);
  if (m.aiSig === before) m.aiSig = messenger.messagesSignature(dir); // 정리 때문에 "새 쪽지"로 오해하지 않게
  m.cleanLast = { at: new Date().toISOString(), ...r };
  saveSettings();
  settingsSend('msg-changed');
  return r;
}

function startMessenger() {
  const dir = msgDir();
  fs.mkdirSync(path.join(dir, 'summary'), { recursive: true });
  messenger.startCollector(dir);
  clearInterval(msgTimer);
  msgTimer = setInterval(() => {
    syncMessenger();
    runMessengerAI(false);
    const last = settings.messenger.cleanLast?.at ? new Date(settings.messenger.cleanLast.at).getTime() : 0;
    if (settings.messenger.autoClean && Date.now() - last > 23 * 60 * 60 * 1000) cleanMessages(); // 하루 한 번
  }, 10 * 60 * 1000);
  // AI가 summary JSON을 쓰면 곧바로 반영
  try {
    msgWatcher?.close();
    msgWatcher = fs.watch(path.join(dir, 'summary'), () => {
      clearTimeout(msgWatchDebounce);
      msgWatchDebounce = setTimeout(syncMessenger, 5000);
    });
  } catch {}
  setTimeout(syncMessenger, 15 * 1000);
}

function stopMessenger() {
  messenger.stopCollector();
  messenger.stopAI();
  clearInterval(msgTimer);
  msgTimer = null;
  try { msgWatcher?.close(); } catch {}
  msgWatcher = null;
}

// ---------- app ----------
app.on('second-instance', () => {
  win?.show();
  win?.focus();
});

app.whenReady().then(() => {
  // 설치 프로그램이 만든 시작 메뉴 바로 가기의 앱 ID(package.json build.appId)와 같아야 Windows 알림이 뜬다
  app.setAppUserModelId('com.paseo.googletaskswidget');
  loadSettings();
  localApi.init({ read: () => readJsonSafe(localTasksFile()), write: (o) => writeJsonSafe(localTasksFile(), o) });
  registerIpc();
  nativeTheme.themeSource = settings.theme;
  nativeTheme.on('updated', () => settings.theme === 'system' && broadcastTheme());
  createWindow();
  if (settings.ttEnabled) for (const c of settings.ttWindows) openTimetable(c);
  if (settings.meal.open) createMealWindow();
  if (settings.roster.open) createRosterWindow();
  if (settings.calendar.open) createCalWindow();
  watchTimetableFiles();
  createTray();
  setupAutoUpdate();
  if (settings.messenger.enabled) startMessenger();
  if (settings.setupDone) maybeShowWhatsNew();
  else {
    // 처음 설치: 바뀐 점 팝업 대신 처음 설정 안내
    settings.lastSeenVersion = app.getVersion();
    saveSettings();
    setTimeout(openSetup, 1500);
  }
  reminders.start(); // 수업·할 일 마감 알림 (20초마다 확인)
  setTimeout(gcalSyncNow, 20 * 1000); // Google 캘린더: 켤 때 한 번, 그다음 5분마다
  setInterval(gcalSyncNow, 5 * 60 * 1000);
  registerDesktopKey();
});

// ---------- 🖥 바탕화면·위젯 보기 단축키 ----------
// 누르면 다른 창을 모두 최소화(위젯은 minimizable:false라 그대로), 다시 누르면 보던 창을 되살림.
let desktopKey = null;
function toggleDesktop() {
  desktopToggle.toggle(() => {
    // 위젯이 다른 창 뒤에 가려져 있었으면 앞으로 (켜 둔 위젯만)
    for (const w of [win, mealWin, rosterWin, calWin, ...ttWins.values()])
      if (w && !w.isDestroyed() && w.isVisible()) w.moveTop();
  }).catch(() => {});
}
function registerDesktopKey() {
  for (const key of ['Control+Alt+W', 'Control+Alt+Shift+W']) {
    try {
      if (globalShortcut.register(key, toggleDesktop)) {
        desktopKey = key;
        break;
      }
    } catch {}
  }
  if (tray) buildTrayMenu(); // 트레이 메뉴에 단축키 표시
  setTimeout(() => desktopToggle.start(), 5000); // 도우미를 미리 띄워 첫 누름도 바로 반응
}
const desktopKeyLabel = () => (desktopKey || '').replace('Control', 'Ctrl').replace(/\+/g, '+');

app.on('will-quit', () => {
  try { globalShortcut.unregisterAll(); } catch {}
  desktopToggle.stop();
});

app.on('before-quit', () => {
  app.isQuitting = true;
  saveSettingsNow();
  stopMessenger();
});

// Windows 종료·재시작·로그오프 때도 바로 저장 (이때는 before-quit이 안 올 수 있음)
app.whenReady().then(() => {
  const { powerMonitor } = require('electron');
  powerMonitor.on('shutdown', saveSettingsNow);
  powerMonitor.on('suspend', saveSettingsNow);
  powerMonitor.on('resume', () => setTimeout(() => win?.webContents.send('refresh'), 5000));
  win?.on('session-end', saveSettingsNow);
});

app.on('window-all-closed', (e) => e.preventDefault());
