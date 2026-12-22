// 🖥 바탕화면·위젯 보기 (단축키 Ctrl+Alt+W)
//  한 번 누르면: 열려 있는 다른 창을 모두 최소화해서 바탕화면과 위젯만 보이게
//  다시 누르면: 최소화했던 창을 원래대로, 보던 창을 앞으로
// 창 다루기는 src/native/desktop.ps1 (PowerShell + Windows API)을 미리 띄워 두고 명령만 보낸다(바로 반응하게).
const { spawn } = require('child_process');
const path = require('path');

let child = null;
let ready = false;
let pending = []; // 응답 기다리는 콜백
let buf = '';
let shown = false; // 지금 "바탕화면 보기" 상태인지

function scriptPath() {
  // 설치 버전에서는 asar 밖(app.asar.unpacked)에 풀려 있어야 PowerShell이 읽을 수 있다
  return path.join(__dirname, 'native', 'desktop.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
}

function start() {
  if (child) return;
  ready = false;
  child = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath()],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line === 'ready') { ready = true; continue; }
      const cb = pending.shift();
      if (cb) cb(line);
    }
  });
  child.on('exit', () => {
    child = null;
    ready = false;
    for (const cb of pending) cb('error exited');
    pending = [];
  });
}

function send(cmd, timeoutMs = 8000) {
  return new Promise((resolve) => {
    start();
    const go = () => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; resolve('error timeout'); } }, timeoutMs);
      pending.push((line) => { if (!done) { done = true; clearTimeout(timer); resolve(line); } });
      child.stdin.write(cmd + '\n');
    };
    if (ready) return go();
    // 처음 한 번은 준비(약 1초)를 기다림
    const t0 = Date.now();
    const wait = setInterval(() => {
      if (ready || !child || Date.now() - t0 > 6000) { clearInterval(wait); child ? go() : resolve('error start'); }
    }, 50);
  });
}

async function toggle(afterHide) {
  if (!shown) {
    const r = await send(`hide ${process.pid}`);
    const n = Number((r.match(/^hidden (\d+)/) || [])[1] || 0);
    shown = n > 0;
    if (afterHide) afterHide();
    return { shown, count: n, raw: r };
  }
  const r = await send('show');
  shown = false;
  return { shown, count: Number((r.match(/^shown (\d+)/) || [])[1] || 0), raw: r };
}

function stop() {
  if (child) try { child.stdin.write('exit\n'); child.kill(); } catch {}
  child = null;
}

module.exports = { start, toggle, stop, send, isShown: () => shown };
