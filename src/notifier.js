// 알림 띄우기: Windows 알림(화면 오른쪽 아래, 알림 센터에 남음)을 쓴다.
// Windows 알림을 띄우지 못하면(개발용 실행 등) 위젯 모양의 작은 팝업을 오른쪽 아래에 12초 동안 대신 보여 준다.
// ※ Windows 알림은 시작 메뉴 바로 가기의 앱 ID와 app.setAppUserModelId 값이 같아야 뜬다 (main.js 참고).
// ※ 화면을 프로젝터로 복제할 때는 Windows가 알림을 자동으로 숨겨 준다(방해 금지) — 수업 중 학생에게 보이지 않게.
const path = require('path');
const { Notification, BrowserWindow, screen } = require('electron');

const ICON = path.join(__dirname, 'assets', 'icon.png');
const live = new Set(); // 알림 객체를 잡아 두어야 알림 센터에서 눌러도 동작함
const popups = []; // { id, win, onClick } — 0번이 가장 아래
let seq = 0;

function placePopups() {
  const wa = screen.getPrimaryDisplay().workArea;
  let y = wa.y + wa.height - 10;
  for (const p of popups) {
    if (p.win.isDestroyed()) continue;
    const b = p.win.getBounds();
    y -= b.height;
    p.win.setBounds({ x: wa.x + wa.width - b.width - 10, y, width: b.width, height: b.height });
    y -= 4;
  }
}

function showPopup({ title, body, onClick }) {
  const id = String(++seq);
  const lines = Math.min(5, String(body || '').split('\n').length);
  const win = new BrowserWindow({
    width: 340,
    height: 62 + lines * 18,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, 'renderer', 'notice.html'), { query: { id, t: title || '', b: body || '' } });
  const item = { id, win, onClick };
  popups.unshift(item);
  placePopups();
  win.once('ready-to-show', () => !win.isDestroyed() && win.showInactive());
  const timer = setTimeout(() => !win.isDestroyed() && win.destroy(), 12 * 1000);
  win.on('closed', () => {
    clearTimeout(timer);
    const i = popups.indexOf(item);
    if (i >= 0) popups.splice(i, 1);
    placePopups();
  });
}

// 팝업을 눌렀을 때 / ✕를 눌렀을 때 (notice.js → IPC)
function popupClicked(id, run) {
  const p = popups.find((x) => x.id === String(id));
  if (!p) return;
  if (run) {
    try {
      p.onClick?.();
    } catch {}
  }
  if (!p.win.isDestroyed()) p.win.destroy();
}

function show({ title, body = '', onClick } = {}) {
  try {
    if (!Notification.isSupported()) return showPopup({ title, body, onClick });
    const n = new Notification({ title, body, icon: ICON, silent: false });
    live.add(n);
    setTimeout(() => live.delete(n), 30 * 60 * 1000);
    n.on('click', () => {
      try {
        onClick?.();
      } catch {}
    });
    n.on('failed', () => {
      live.delete(n);
      showPopup({ title, body, onClick });
    });
    n.show();
  } catch {
    showPopup({ title, body, onClick });
  }
}

module.exports = { show, showPopup, popupClicked };
