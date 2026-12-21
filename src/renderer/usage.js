// 🤖 AI 사용량 창 — main(aiUsage.js)이 이 PC 기록에서 읽은 숫자만 보여 준다.
const $ = (id) => document.getElementById(id) || document.createElement('div');
const REFRESH_MS = 60 * 1000;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const pad = (n) => String(n).padStart(2, '0');
const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function when(t) {
  if (!t) return '';
  const d = new Date(t);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === d.toDateString();
  return sameDay ? hm(t) : tmr ? `내일 ${hm(t)}` : `${d.getMonth() + 1}/${d.getDate()} ${hm(t)}`;
}
function ago(t) {
  if (!t) return '기록 없음';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
}
function fmtTok(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K';
  return String(n || 0);
}

// 막대: 사용률에 따라 보통 / 주의(70%~) / 위험(90%~)
function bar(label, pct, sub) {
  const row = el('div', 'row');
  row.append(el('span', 'lab', label));
  const track = el('div', 'track');
  const fill = el('div', 'fill' + (pct >= 90 ? ' danger' : pct >= 70 ? ' warn' : ''));
  fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
  track.append(fill);
  row.append(track, el('span', 'pct', `${pct}%`));
  const wrap = el('div', 'bar');
  wrap.append(row);
  if (sub) wrap.append(el('div', 'sub', sub));
  return wrap;
}

function renderCodex(c) {
  const body = $('codexBody');
  $('codexPlan').classList.toggle('hidden', !c?.plan);
  $('codexPlan').textContent = (c?.plan || '').toUpperCase();
  if (!c) {
    body.replaceChildren(el('div', 'empty muted', '이 PC에 Codex 사용 기록이 없어요'));
    return;
  }
  const parts = [];
  if (c.primary) parts.push(bar('5시간', c.primary.used, c.primary.resetsAt ? `${when(c.primary.resetsAt)} 초기화` : '초기화됨 · 지금 0%'));
  if (c.secondary) parts.push(bar('주간', c.secondary.used, c.secondary.resetsAt ? `${when(c.secondary.resetsAt)} 초기화` : '초기화됨'));
  if (c.limited) parts.push(el('div', 'alert', '⚠ 한도에 도달했어요'));
  parts.push(el('div', 'foot muted', `마지막 사용 ${ago(c.at)} · 공식 한도 기준`));
  body.replaceChildren(...parts);
}

function renderClaude(c) {
  const body = $('claudeBody');
  $('claudeModel').classList.toggle('hidden', !c?.model);
  $('claudeModel').textContent = (c?.model || '').replace(/^claude-/, '').replace(/-\d.*$/, '');
  if (!c) {
    body.replaceChildren(el('div', 'empty muted', '이 PC에 Claude Code 사용 기록이 없어요'));
    return;
  }
  const parts = [];
  const b = c.block;
  const cur = el('div', 'stat big');
  cur.append(el('span', 'lab', '5시간'));
  cur.append(el('span', 'num', b ? `${fmtTok(b.tok)} 토큰` : '사용 안 함'));
  cur.append(el('span', 'sub2', b ? `${b.msgs}회 · ${hm(b.end)} 초기화(추정)` : ''));
  parts.push(cur);
  const two = el('div', 'stat');
  two.append(el('span', 'lab', '오늘'), el('span', 'num', `${fmtTok(c.today.tok)} · ${c.today.msgs}회`));
  const week = el('div', 'stat');
  week.append(el('span', 'lab', '7일'), el('span', 'num', `${fmtTok(c.week.tok)} · ${c.week.msgs}회`));
  parts.push(two, week);
  parts.push(el('div', 'foot muted', `마지막 사용 ${ago(c.at)} · 한도 %는 PC에 없어 「사이트 ↗」에서`));
  body.replaceChildren(...parts);
}

function renderGemini(g) {
  const body = $('geminiBody');
  if (!g) {
    body.replaceChildren(el('div', 'empty muted', '이 PC에 사용 기록이 없어요 (앱·웹 사용량은 사이트에서)'));
    return;
  }
  const s = el('div', 'stat');
  s.append(el('span', 'lab', 'CLI'), el('span', 'num', `오늘 ${g.today}개 · 7일 ${g.week}개 대화`));
  body.replaceChildren(s, el('div', 'foot muted', `마지막 사용 ${ago(g.at)}`));
}

let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  $('btnRefresh').classList.add('spin');
  try {
    const r = await window.usage.get();
    if (!r.ok) throw new Error(r.error);
    renderCodex(r.data.codex);
    renderClaude(r.data.claude);
    renderGemini(r.data.gemini);
    $('statusMsg').textContent = `업데이트 ${hm(r.data.at)}`;
  } catch (e) {
    $('statusMsg').textContent = '⚠ ' + e.message;
  } finally {
    loading = false;
    $('btnRefresh').classList.remove('spin');
  }
}

for (const b of document.querySelectorAll('[data-site]')) b.onclick = () => window.usage.openSite(b.dataset.site);
$('btnRefresh').onclick = load;
$('btnHide').onclick = () => window.usage.hide();
$('btnSettings').onclick = () => window.gt?.openSettings?.('common');

let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.usage.setPinned(!pinned);
window.usage.onPinChanged(renderPin);
window.usage.pinned().then((r) => r.ok && renderPin(r.data));

setInterval(() => !document.hidden && load(), REFRESH_MS);
window.addEventListener('focus', load);
load();
