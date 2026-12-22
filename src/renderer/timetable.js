const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get('id');
const DAYS = ['월', '화', '수', '목', '금'];

const state = { sel: null, week: null, currentWeek: null, weekIndexes: [] };

const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function showMsg(text) {
  $('msg').textContent = text;
  $('msg').classList.toggle('hidden', !text);
  $('grid').classList.toggle('hidden', !!text);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function render(tt) {
  const today = todayStr();
  const head = el('tr');
  head.append(el('th', 'p'));
  tt.days.forEach((d, i) => {
    const [, m, dd] = d.date.split('-').map(Number);
    const th = el('th', d.date === today ? 'today' : '', DAYS[i]);
    th.title = `${m}/${dd}`;
    head.append(th);
  });
  const rows = [head];
  for (let p = 0; p < tt.periods; p++) {
    const tr = el('tr');
    const no = el('td', 'p', String(p + 1));
    no.dataset.p = p;
    tr.append(no);
    tt.days.forEach((d, i) => {
      if (d.off) {
        if (p === 0) {
          const td = el('td', 'off-label', '휴일');
          td.rowSpan = tt.periods;
          tr.append(td);
        }
        return;
      }
      const items = tt.cells[p][i];
      const td = el('td', 'c' + (d.date === today ? ' today' : '') + (items.length ? '' : ' empty'));
      td.dataset.p = p;
      td.dataset.d = i;
      for (const it of items) {
        td.append(el('div', 's', it.subject), el('div', 't', it.sub));
        td.title = items.map((x) => `${x.subject} ${x.sub}`).join('\n');
      }
      tr.append(td);
    });
    rows.push(tr);
  }
  $('grid').replaceChildren(...rows);

  const [, m, d] = tt.week.monday.split('-').map(Number);
  $('weekLabel').textContent = `${m}/${d}주`;
  $('weekLabel').classList.toggle('other', tt.week.index !== state.currentWeek);
  const i = tt.weekIndexes.indexOf(tt.week.index);
  $('prevWeek').disabled = i <= 0;
  $('nextWeek').disabled = i >= tt.weekIndexes.length - 1;
  showMsg('');
  shown = tt;
  markNow();
}

// ---------- 지금 수업 (설정 > 시간표 > 수업 시간에서 교시 시각을 넣은 경우) ----------
let shown = null; // 지금 그려 둔 시간표
let bell = null; // { has, days: [월..금][교시] {p, s, e}|null } (분 단위)
const hhmm = (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
async function loadBell() {
  const r = await window.gt.ttBell();
  bell = r.ok ? r.data : null;
  markNow();
}
function markNow() {
  const grid = $('grid');
  for (const x of grid.querySelectorAll('.now, .next')) x.classList.remove('now', 'next');
  const line = $('nowLine');
  line.classList.add('hidden');
  if (!bell?.has || !shown || $('grid').classList.contains('hidden')) return;
  const now = new Date();
  const di = (now.getDay() + 6) % 7; // 월=0
  const day = shown.days[di];
  if (di > 4 || !day || day.off || day.date !== todayStr()) return; // 주말·휴일·다른 주
  const m = now.getHours() * 60 + now.getMinutes();
  const sch = (bell.days[di] || []).filter((x) => x && x.p < shown.periods);
  if (!sch.length) return;
  const cur = sch.find((x) => x.s <= m && m < x.e);
  const next = sch.find((x) => x.s > m);
  const what = (p) => (shown.cells[p]?.[di] || []).map((it) => `${it.subject} ${it.sub}`.trim()).join(', ');
  const target = cur || next;
  if (target) {
    const cls = cur ? 'now' : 'next';
    grid.querySelector(`td.c[data-p="${target.p}"][data-d="${di}"]`)?.classList.add(cls);
    grid.querySelector(`td.p[data-p="${target.p}"]`)?.classList.add(cls);
  }
  let text = '';
  if (cur) text = `지금 ${cur.p + 1}교시${what(cur.p) ? ' · ' + what(cur.p) : ''} · ${hhmm(cur.e)}까지`;
  else if (next) text = `다음 ${next.p + 1}교시 ${hhmm(next.s)} · ${what(next.p) || '빈 시간'}`;
  else if (m >= sch[sch.length - 1].e) text = '오늘 수업 끝';
  if (text) {
    line.textContent = text;
    line.classList.remove('hidden');
  }
}
setInterval(markNow, 30 * 1000);

async function load(weekIndex = state.week) {
  if (!state.sel) {
    showMsg('위에서 교사 또는 학급을 선택하세요');
    return;
  }
  const r = await window.gt.ttGet(state.sel, weekIndex);
  if (!r.ok) {
    showMsg(r.error === 'NO_COMCIGAN' ? '컴시간 알리미 데이터를 찾을 수 없습니다' : '⚠ ' + r.error);
    return;
  }
  if (r.data.empty) {
    showMsg('내 시간표가 비어 있어요.\n⚙ 설정의 「내 시간표 직접 입력」에서 입력하세요');
    $('weekLabel').textContent = '';
    return;
  }
  if (weekIndex == null) state.currentWeek = r.data.week.index;
  state.week = r.data.week.index;
  state.weekIndexes = r.data.weekIndexes;
  render(r.data);
}

async function init() {
  const [opt, conf, pin] = await Promise.all([window.gt.ttOptions(), window.gt.ttConf(id), window.gt.pinned()]);
  renderPin(pin.ok && pin.data);
  if (!opt.ok) {
    $('who').classList.add('hidden');
    showMsg(opt.error === 'NO_COMCIGAN'
      ? '이 PC에서 컴시간 알리미 데이터를 찾을 수 없습니다.\n(알리미를 설치하고 한 번 실행해 주세요)'
      : '⚠ ' + opt.error);
    return;
  }
  const sel = $('who');
  const ph = el('option', '', '— 선택 —');
  const gM = el('optgroup');
  gM.label = '직접 입력';
  const mo = el('option', '', '내 시간표');
  mo.value = 'my:me';
  gM.append(mo);
  ph.value = '';
  const gT = el('optgroup');
  gT.label = '교사';
  for (const t of opt.data.teachers) {
    const o = el('option', '', t.name);
    o.value = `teacher:${t.id}`;
    gT.append(o);
  }
  const gC = el('optgroup');
  gC.label = '학급';
  for (const c of opt.data.classes) {
    const o = el('option', '', c.replace('-', '학년 ') + '반');
    o.value = `class:${c}`;
    gC.append(o);
  }
  sel.replaceChildren(ph, gM, ...(opt.data.teachers.length ? [gT] : []), ...(opt.data.classes.length ? [gC] : []));

  let c = conf.ok && conf.data;
  // 컴시간 알리미가 없고 아직 고른 게 없으면 내 시간표를 기본으로
  if (!c?.mode && opt.data.noComcigan) {
    c = { mode: 'my', target: 'me' };
    window.gt.ttSet(id, c);
  }
  if (c?.mode) {
    state.sel = { mode: c.mode, target: c.target };
    sel.value = `${c.mode}:${c.target}`;
  }
  await load(null);
}

$('who').onchange = async (e) => {
  const v = e.target.value;
  if (!v) return;
  const [mode, target] = v.split(':');
  state.sel = { mode, target };
  await window.gt.ttSet(id, state.sel);
  await load(state.week);
};

function step(dir) {
  const i = state.weekIndexes.indexOf(state.week) + dir;
  if (i >= 0 && i < state.weekIndexes.length) load(state.weekIndexes[i]);
}
$('prevWeek').onclick = () => step(-1);
$('nextWeek').onclick = () => step(1);
$('weekLabel').onclick = () => load(null);

let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.gt.setPinned(!pinned);
$('btnSettings').onclick = () => window.gt.openSettings('timetable');
window.gt.onPinChanged(renderPin);

$('btnClose').onclick = () => window.gt.ttClose(id);

// 알리미가 새 시간표를 받았을 때(교시 시각을 바꿨을 때도), 그리고 날짜가 바뀌었을 때 갱신
window.gt.onTtChanged(() => {
  loadBell();
  load(state.week === state.currentWeek ? null : state.week);
});
let lastDay = todayStr();
setInterval(() => {
  if (todayStr() !== lastDay) {
    lastDay = todayStr();
    load(null);
  }
}, 60 * 1000);

init();
loadBell();
