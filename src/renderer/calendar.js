const $ = (id) => document.getElementById(id);
const CHECK_MS = 60 * 60 * 1000; // 1시간마다 확인 (실제 NEIS 조회는 main이 12시간마다)
const WD = '일월화수목금토';

const state = {
  settings: null,
  month: firstOfMonth(new Date()), // 보고 있는 달
  months: new Map(), // 'YYYYMM' -> { events, fetchedAt, stale, error }
  selected: null, // 'YYYYMMDD' (누른 날짜)
};

// ---------- helpers ----------
function firstOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const ymOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}`;
const parse = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const todayStr = () => ymd(new Date());
const short = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let statusTimer;
function setStatus(msg, sticky = false) {
  $('statusMsg').textContent = msg || '';
  clearTimeout(statusTimer);
  if (msg && !sticky) statusTimer = setTimeout(() => ($('statusMsg').textContent = ''), 5000);
}

function showView(name) {
  for (const v of ['viewSchool', 'viewCal']) $(v).classList.toggle('hidden', v !== name);
}

// ---------- data ----------
const inflight = new Map();
async function loadMonth(ym, force = false) {
  if (!force && inflight.has(ym)) return inflight.get(ym);
  const p = window.cal.month(ym, force).then((r) => {
    if (!r.ok) throw new Error(r.error);
    state.months.set(ym, r.data);
    return r.data;
  }).finally(() => inflight.delete(ym));
  inflight.set(ym, p);
  return p;
}

function eventsOn(dateStr) {
  return state.months.get(dateStr.slice(0, 6))?.events.filter((e) => e.date === dateStr) || [];
}

// 같은 이름이 연달아 있으면 (주말 건너뛰어도) 하나로 묶기: 시험 12/7~12/10
function mergeRanges(events) {
  const out = [];
  const open = new Map(); // name -> 마지막 묶음
  for (const e of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    const last = open.get(e.name);
    if (last) {
      let d = addDays(parse(last.to), 1);
      const target = parse(e.date);
      while (d < target && isWeekend(d)) d = addDays(d, 1);
      if (ymd(d) === e.date) {
        last.to = e.date;
        continue;
      }
    }
    const item = { ...e, from: e.date, to: e.date };
    open.set(e.name, item);
    out.push(item);
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

// ---------- rendering ----------
function renderSchoolName() {
  const s = state.settings?.school;
  $('schoolName').textContent = s ? `🗓 ${s.name}` : '🗓 학사일정';
}

function renderGrid() {
  const m = state.month;
  $('monthLabel').textContent = `${m.getFullYear()}년 ${m.getMonth() + 1}월`;
  const start = addDays(m, -m.getDay());
  const last = new Date(m.getFullYear(), m.getMonth() + 1, 0);
  const weeks = Math.ceil((m.getDay() + last.getDate()) / 7);
  const today = todayStr();
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(start, i);
    const ds = ymd(d);
    const evs = eventsOn(ds);
    const red = isWeekend(d) || evs.some((e) => e.holiday);
    const cell = el('div', 'day');
    if (red) cell.classList.add('red');
    if (d.getMonth() !== m.getMonth()) cell.classList.add('other');
    if (ds === today) cell.classList.add('today');
    if (ds === state.selected) cell.classList.add('selected');
    cell.append(el('span', 'num', String(d.getDate())));
    const dots = el('div', 'dots');
    for (const e of evs.slice(0, 3)) dots.append(el('span', 'dot' + (e.holiday ? ' red' : '')));
    cell.append(dots);
    if (evs.length) {
      const first = evs.find((e) => !e.holiday) || evs[0];
      cell.append(el('div', 'ev' + (first.holiday ? ' red' : ''), first.name + (evs.length > 1 ? ` +${evs.length - 1}` : '')));
      cell.title = evs.map((e) => e.name).join('\n');
    }
    cell.onclick = () => selectDate(ds);
    cells.push(cell);
  }
  $('grid').replaceChildren(...cells);
}

function eventRow(e, { showDate, dday }) {
  const li = el('li', 'event');
  if (showDate) {
    li.append(el('span', 'when', e.from === e.to ? short(e.from) : `${short(e.from)}~\n${short(e.to)}`));
    li.querySelector('.when').style.whiteSpace = 'pre-line';
  }
  const what = el('span', 'what' + (e.holiday ? ' red' : ''), e.name);
  if (e.grades.length) what.append(el('span', 'tag', e.grades.join('·') + '학년'));
  if (!showDate && e.kind && e.kind !== '해당없음') what.append(el('span', 'tag', e.kind));
  if (e.content && e.content !== e.name) what.append(el('span', 'sub', e.content));
  li.append(what);
  if (dday) {
    const t = todayStr();
    const n = Math.round((parse(e.from) - parse(t)) / 86400000);
    if (e.from <= t && t <= e.to) li.append(el('span', 'dday now', e.from === e.to ? '오늘' : '진행 중'));
    else if (n > 0) li.append(el('span', 'dday', `D-${n}`));
  }
  li.onclick = () => selectDate(e.from);
  return li;
}

function renderList() {
  const list = $('list');
  const back = $('btnListBack');
  if (state.selected) {
    const d = parse(state.selected);
    $('listTitle').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
    back.classList.remove('hidden');
    const evs = eventsOn(state.selected);
    list.replaceChildren(
      ...(evs.length
        ? evs.map((e) => eventRow({ ...e, from: e.date, to: e.date }, { showDate: false }))
        : [el('li', 'muted center', state.months.has(state.selected.slice(0, 6)) ? '일정이 없어요' : '불러오는 중…')])
    );
    return;
  }
  back.classList.add('hidden');
  const now = new Date();
  const isThisMonth = ymOf(state.month) === ymOf(now);
  if (isThisMonth) {
    // 오늘부터 60일 안의 일정
    $('listTitle').textContent = '다가오는 일정';
    const t = todayStr();
    const end = ymd(addDays(now, 60));
    const all = [ymOf(now), ymOf(addMonths(now, 1)), ymOf(addMonths(now, 2))]
      .flatMap((ym) => state.months.get(ym)?.events || []);
    // 이미 시작한 묶음(방학 등)도 보이도록 지난 2주 일정까지 묶은 뒤 거르기
    const from = ymd(addDays(now, -14));
    const items = mergeRanges(all.filter((e) => e.date >= from && e.date <= end)).filter((e) => e.to >= t);
    list.replaceChildren(
      ...(items.length
        ? items.slice(0, 20).map((e) => eventRow(e, { showDate: true, dday: true }))
        : [el('li', 'muted center', state.months.has(ymOf(now)) ? '다가오는 일정이 없어요' : '불러오는 중…')])
    );
  } else {
    const ym = ymOf(state.month);
    $('listTitle').textContent = `${state.month.getMonth() + 1}월 일정`;
    const data = state.months.get(ym);
    const items = mergeRanges(data?.events || []);
    list.replaceChildren(
      ...(items.length
        ? items.map((e) => eventRow(e, { showDate: true }))
        : [el('li', 'muted center', data ? '이 달은 일정이 없어요' : '불러오는 중…')])
    );
  }
}

function render() {
  renderGrid();
  renderList();
}

function renderStatus() {
  const data = state.months.get(ymOf(state.month));
  if (!data) return;
  const t = new Date(data.fetchedAt);
  const when = `${t.getMonth() + 1}/${t.getDate()} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  if (data.stale) setStatus(`⚠ ${data.error} · ${when} 저장본`, true);
  else setStatus(`업데이트 ${when}`, true);
}

// 보고 있는 달 (+ 이번 달이면 다음 두 달: 다가오는 일정용) 불러오기
async function show(force = false) {
  render();
  const now = new Date();
  const want = new Set([ymOf(state.month)]);
  if (ymOf(state.month) === ymOf(now)) {
    want.add(ymOf(addMonths(now, 1)));
    want.add(ymOf(addMonths(now, 2)));
  }
  const shown = state.month;
  const main = ymOf(state.month);
  try {
    await Promise.all([...want].map((ym) =>
      loadMonth(ym, force).catch((e) => {
        if (ym === main) throw e;
      })
    ));
    if (shown !== state.month) return;
    render();
    renderStatus();
  } catch (e) {
    if (shown !== state.month) return;
    render();
    setStatus('⚠ ' + e.message, true);
  }
}

function moveMonth(delta) {
  state.month = addMonths(state.month, delta);
  state.selected = null;
  show();
}

function goToday() {
  state.month = firstOfMonth(new Date());
  state.selected = null;
  show();
}

function selectDate(ds) {
  if (state.selected === ds) {
    state.selected = null;
    render();
    return;
  }
  state.selected = ds;
  const d = parse(ds);
  if (ymOf(d) !== ymOf(state.month)) {
    state.month = firstOfMonth(d);
    show();
  } else render();
}

// ---------- school ----------
function openSchoolPicker() {
  showView('viewSchool');
  $('btnCancelSchool').classList.toggle('hidden', !state.settings?.school);
  $('schoolList').replaceChildren();
  $('searchMsg').textContent = '';
  $('searchInput').value = '';
  $('searchInput').focus();
}

function useSchool(school) {
  state.settings.school = school;
  state.months.clear();
  state.selected = null;
  renderSchoolName();
  if (!school) return openSchoolPicker();
  showView('viewCal');
  goToday();
}

$('searchForm').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('searchInput').value.trim();
  if (!q) return;
  $('searchMsg').textContent = '검색 중…';
  const r = await window.cal.searchSchool(q);
  if (!r.ok) {
    $('searchMsg').textContent = '⚠ ' + r.error;
    return;
  }
  const { total, schools } = r.data;
  $('searchMsg').textContent = !total
    ? '검색 결과가 없습니다'
    : total > schools.length
      ? `${total}개 중 ${schools.length}개만 표시됩니다. 이름을 더 자세히 입력해 보세요.`
      : '';
  $('schoolList').replaceChildren(
    ...schools.map((s) => {
      const li = el('li', 'school-item');
      li.append(el('div', 'school-title', s.name), el('div', 'muted', `${s.office} · ${s.address || ''}`));
      li.onclick = async () => {
        await window.cal.setSchool(s);
        useSchool(s);
      };
      return li;
    })
  );
};

$('btnCancelSchool').onclick = () => showView('viewCal');
$('schoolName').onclick = openSchoolPicker;

// 급식 창에서 학교를 바꾸면 따라 바꾼다
window.cal.onSettingsChanged((s) => {
  if (state.settings?.school?.schoolCode === s.school?.schoolCode) return;
  state.settings = { ...state.settings, ...s };
  useSchool(s.school);
});

// ---------- toolbar ----------
$('btnPrev').onclick = () => moveMonth(-1);
$('btnNext').onclick = () => moveMonth(1);
$('monthLabel').onclick = goToday;
$('btnListBack').onclick = () => {
  state.selected = null;
  render();
};
$('btnRefresh').onclick = () => state.settings?.school && show(true);
$('btnHide').onclick = () => window.cal.hide();

let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.cal.setPinned(!pinned);
window.cal.onPinChanged(renderPin);
window.cal.onRefresh(() => state.settings?.school && show(true));

const calVisible = () => state.settings?.school && !$('viewCal').classList.contains('hidden');
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || !calVisible()) return;
  if (e.key === 'ArrowLeft') moveMonth(-1);
  if (e.key === 'ArrowRight') moveMonth(1);
  if (e.key === 'Escape' && state.selected) {
    state.selected = null;
    render();
  }
});

// ---------- boot ----------
async function init() {
  const r = await window.cal.settings();
  state.settings = r.data || {};
  renderPin(state.settings.alwaysOnTop);
  renderSchoolName();
  if (!state.settings.school) {
    openSchoolPicker();
    return;
  }
  showView('viewCal');
  show();
}

// 자정이 지나면 오늘 표시 갱신 (이번 달을 보고 있었으면 새 달로 따라감)
let lastDay = todayStr();
setInterval(() => {
  if (!calVisible()) return;
  const now = todayStr();
  if (now === lastDay) return;
  const wasThisMonth = ymOf(state.month) === lastDay.slice(0, 6);
  lastDay = now;
  if (wasThisMonth) goToday();
  else render();
}, 60 * 1000);
setInterval(() => calVisible() && show(), CHECK_MS);
window.addEventListener('focus', () => calVisible() && show());

init();
