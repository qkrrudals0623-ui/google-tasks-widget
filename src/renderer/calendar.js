// 캘린더 창: 내 일정(이 PC에 저장) + 나이스 학사일정(읽기 전용)
const $ = (id) => document.getElementById(id);
const CHECK_MS = 60 * 60 * 1000; // 1시간마다 확인 (실제 NEIS 조회는 main이 12시간마다)
const WD = '일월화수목금토';
const COLORS = ['blue', 'green', 'red', 'orange', 'yellow', 'teal', 'purple', 'gray'];
const COLOR_NAMES = { blue: '파랑', green: '초록', red: '빨강', orange: '주황', yellow: '노랑', teal: '청록', purple: '보라', gray: '회색' };

const state = {
  settings: { view: 'month', showNeis: true },
  cursor: today0(), // 선택한 날짜 (보고 있는 달/주/일의 기준)
  months: new Map(), // NEIS 'YYYYMM' -> { events, fetchedAt, stale, error }
  mine: [], // 내 일정
  editing: null, // 고치는 일정 (null = 새 일정)
};

// ---------- 날짜 helpers ----------
function today0() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; // 20261216
const iso = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; // 2026-12-16
const ymOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}`;
const parse = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const short = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
const longDate = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
const weekStart = (d) => addDays(d, -d.getDay());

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
  if (msg && !sticky) statusTimer = setTimeout(renderStatus, 4000);
}

function showView(name) {
  for (const v of ['viewSchool', 'viewCal']) $(v).classList.toggle('hidden', v !== name);
}

// ---------- 데이터 ----------
const inflight = new Map();
function loadMonth(ym, force = false) {
  if (!force && inflight.has(ym)) return inflight.get(ym);
  const p = window.cal.month(ym, force).then((r) => {
    if (!r.ok) throw new Error(r.error);
    state.months.set(ym, r.data);
    return r.data;
  }).finally(() => inflight.delete(ym));
  inflight.set(ym, p);
  return p;
}

async function loadMine() {
  const r = await window.cal.events();
  if (r.ok) state.mine = r.data;
  else setStatus('⚠ ' + r.error, true);
}

// 같은 이름이 하루도 빠짐없이 이어지면 하나의 막대로 묶기 (여름방학, 시험 기간 등)
function mergeNeis(events) {
  const out = [];
  const last = new Map();
  for (const e of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    const prev = last.get(e.name);
    if (prev && ymd(addDays(parse(prev.end), 1)) === e.date) {
      prev.end = e.date;
      continue;
    }
    const item = {
      key: 'n' + e.date + e.name,
      title: e.name,
      start: e.date,
      end: e.date,
      mine: false,
      color: e.holiday ? 'holiday' : 'neis',
      holiday: e.holiday,
      grades: e.grades,
      kind: e.kind,
      memo: e.content,
    };
    last.set(e.name, item);
    out.push(item);
  }
  return out;
}

// 화면에 그릴 일정 (from~to 'YYYYMMDD' 와 겹치는 것)
function itemsIn(from, to) {
  const mine = state.mine
    .map((e) => ({
      key: e.id,
      title: e.title,
      start: e.start.replace(/-/g, ''),
      end: (e.end || e.start).replace(/-/g, ''),
      mine: true,
      color: COLORS.includes(e.color) ? e.color : 'blue',
      memo: e.memo,
      ev: e,
    }))
    .filter((x) => x.start <= to && x.end >= from);
  let neis = [];
  if (state.settings.showNeis) {
    const raw = [...state.months.values()].flatMap((m) => m.events);
    neis = mergeNeis(raw).filter((x) => x.start <= to && x.end >= from);
  }
  // 긴 일정 먼저, 같은 길이면 내 일정 먼저
  return [...mine, ...neis].sort((a, b) =>
    a.start.localeCompare(b.start) || daysBetween(b.start, b.end) - daysBetween(a.start, a.end) || b.mine - a.mine
  );
}

// 그날이 휴일인지 (나이스 공휴일·휴업일)
function isHolidayNeis(ds) {
  return state.months.get(ds.slice(0, 6))?.events.some((e) => e.date === ds && e.holiday);
}

// ---------- 그리기 ----------
function renderSchoolName() {
  const s = state.settings.school;
  $('schoolName').textContent = s ? `🗓 ${s.name}` : '🗓 캘린더';
  $('menuSchool').textContent = s ? `학교 변경 (${s.name})` : '학교 선택';
}

function renderNav() {
  const v = state.settings.view;
  const c = state.cursor;
  if (v === 'month') $('navLabel').textContent = `${c.getFullYear()}년 ${c.getMonth() + 1}월`;
  else if (v === 'week') {
    const a = weekStart(c), b = addDays(a, 6);
    $('navLabel').textContent = `${a.getMonth() + 1}/${a.getDate()} ~ ${b.getMonth() + 1}/${b.getDate()}`;
  } else $('navLabel').textContent = `${c.getMonth() + 1}월 ${c.getDate()}일 (${WD[c.getDay()]})`;
  for (const b of $('viewSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.view === v);
  $('monthView').classList.toggle('hidden', v !== 'month');
  $('weekView').classList.toggle('hidden', v !== 'week');
  $('dayPanel').classList.toggle('hidden', v === 'week');
  $('dayPanel').classList.toggle('full', v === 'day');
}

function dayClasses(cell, d) {
  const ds = ymd(d);
  if (isWeekend(d) || isHolidayNeis(ds)) cell.classList.add('red');
  if (ds === ymd(today0())) cell.classList.add('today');
  if (ds === ymd(state.cursor)) cell.classList.add('selected');
}

function barEl(it, cls = 'bar') {
  const b = el('div', `${cls} c-${it.color}`, it.title);
  b.title = it.title + (it.start !== it.end ? `\n${short(it.start)} ~ ${short(it.end)}` : '') + (it.memo ? `\n${it.memo}` : '');
  b.onclick = (e) => {
    e.stopPropagation();
    if (it.mine) openEditor(it.ev);
    else select(parse(e.currentTarget.dataset.day || it.start));
  };
  b.ondblclick = (e) => e.stopPropagation();
  return b;
}

// 월간: 주마다 한 줄, 일정은 날짜를 가로지르는 막대
function renderMonth() {
  const c = state.cursor;
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const lastDay = new Date(c.getFullYear(), c.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((first.getDay() + lastDay) / 7);
  const start = weekStart(first);
  const grid = $('grid');
  const weekH = (grid.clientHeight || 300) / weeks;
  const lanes = Math.max(1, Math.floor((weekH - 21) / 18)); // 한 주에 보일 막대 줄 수
  const items = itemsIn(ymd(start), ymd(addDays(start, weeks * 7 - 1)));

  const rows = [];
  for (let w = 0; w < weeks; w++) {
    const ws = addDays(start, w * 7);
    const wsS = ymd(ws), weS = ymd(addDays(ws, 6));
    const row = el('div', 'week');
    row.style.gridTemplateRows = `20px repeat(${lanes}, 16px) 1fr`;
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i);
      const cell = el('div', 'cell');
      cell.style.gridColumn = String(i + 1);
      cell.style.gridRow = '1 / -1';
      if (d.getMonth() !== c.getMonth()) cell.classList.add('other');
      dayClasses(cell, d);
      cell.append(el('span', 'num', String(d.getDate())));
      cell.onclick = () => select(d);
      cell.ondblclick = () => openEditor(null, d);
      row.append(cell);
    }
    // 줄 배정 (빈 줄 중 가장 위)
    const segs = items
      .filter((it) => it.start <= weS && it.end >= wsS)
      .map((it) => {
        const s = it.start < wsS ? wsS : it.start;
        const e = it.end > weS ? weS : it.end;
        return { it, col: daysBetween(wsS, s), span: daysBetween(s, e) + 1, contL: it.start < wsS, contR: it.end > weS };
      });
    const laneEnd = [];
    for (const sg of segs) {
      let l = laneEnd.findIndex((end) => end < sg.col);
      if (l < 0) l = laneEnd.length;
      laneEnd[l] = sg.col + sg.span - 1;
      sg.lane = l;
    }
    const fits = laneEnd.length <= lanes;
    const shownLanes = fits ? lanes : lanes - 1;
    const hidden = Array(7).fill(0);
    for (const sg of segs) {
      if (sg.lane >= shownLanes) {
        for (let k = sg.col; k < sg.col + sg.span; k++) hidden[k]++;
        continue;
      }
      const b = barEl(sg.it);
      if (sg.contL) b.classList.add('cont-l');
      if (sg.contR) b.classList.add('cont-r');
      b.dataset.day = ymd(addDays(ws, sg.col));
      b.style.gridColumn = `${sg.col + 1} / span ${sg.span}`;
      b.style.gridRow = String(sg.lane + 2);
      row.append(b);
    }
    hidden.forEach((n, k) => {
      if (!n) return;
      const m = el('div', 'more', `+${n}`);
      m.style.gridColumn = String(k + 1);
      m.style.gridRow = String(shownLanes + 2);
      m.onclick = (e) => {
        e.stopPropagation();
        select(addDays(ws, k));
      };
      row.append(m);
    });
    rows.push(row);
  }
  grid.replaceChildren(...rows);
}

// 주간: 하루 한 줄, 그날 일정 칩
function renderWeek() {
  const ws = weekStart(state.cursor);
  const rows = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    const ds = ymd(d);
    const row = el('div', 'wrow');
    dayClasses(row, d);
    const lab = el('div', 'wlabel');
    lab.append(el('span', 'wd', WD[d.getDay()]), el('span', 'num', String(d.getDate())));
    const chips = el('div', 'wchips');
    const its = itemsIn(ds, ds);
    for (const it of its) {
      const b = barEl(it, 'chip');
      if (it.start !== it.end) b.textContent = `${it.title} (${daysBetween(it.start, ds) + 1}/${daysBetween(it.start, it.end) + 1}일)`;
      chips.append(b);
    }
    if (!its.length) chips.append(el('span', 'muted empty', ''));
    row.append(lab, chips);
    row.onclick = () => select(d);
    row.ondblclick = () => openEditor(null, d);
    rows.push(row);
  }
  $('weekView').replaceChildren(...rows);
}

// 선택한 날짜의 일정 목록 (월간 아래, 일간 전체)
function renderDay() {
  const d = state.cursor;
  const ds = ymd(d);
  $('dayTitle').textContent = (ds === ymd(today0()) ? '오늘 · ' : '') + longDate(d);
  const its = itemsIn(ds, ds);
  const list = $('dayList');
  if (!its.length) {
    list.replaceChildren(el('li', 'muted center', '일정이 없어요 · 날짜를 두 번 누르거나 ＋로 추가'));
    return;
  }
  list.replaceChildren(...its.map((it) => {
    const li = el('li', `event c-${it.color}` + (it.mine ? ' mine' : ''));
    const what = el('div', 'what', it.title);
    if (!it.mine) what.append(el('span', 'tag', '나이스'));
    if (it.grades?.length) what.append(el('span', 'tag', it.grades.join('·') + '학년'));
    if (it.kind && it.kind !== '해당없음') what.append(el('span', 'tag', it.kind));
    li.append(what);
    const sub = [];
    if (it.start !== it.end) sub.push(`${short(it.start)} ~ ${short(it.end)}`);
    if (it.memo && it.memo !== it.title) sub.push(it.memo);
    if (sub.length) li.append(el('div', 'sub', sub.join('\n')));
    li.title = it.mine ? '눌러서 고치기' : '나이스 학사일정 (읽기 전용)';
    if (it.mine) li.onclick = () => openEditor(it.ev);
    return li;
  }));
}

function render() {
  renderNav();
  const v = state.settings.view;
  if (v === 'month') renderMonth();
  if (v === 'week') renderWeek();
  if (v !== 'week') renderDay();
}

function renderStatus() {
  if (!state.settings.showNeis) return setStatus('', true);
  if (!state.settings.school) return setStatus('⚙에서 학교를 고르면 학사일정도 보여요', true);
  const data = state.months.get(ymOf(state.cursor));
  if (!data) return;
  const t = new Date(data.fetchedAt);
  const when = `${t.getMonth() + 1}/${t.getDate()} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  setStatus(data.stale ? `⚠ ${data.error} · 학사일정 ${when} 저장본` : `학사일정 업데이트 ${when}`, true);
}

// 보이는 기간의 나이스 학사일정 불러오기
async function show(force = false) {
  render();
  if (!state.settings.showNeis || !state.settings.school) return renderStatus();
  const c = state.cursor;
  const v = state.settings.view;
  let a = c, b = c;
  if (v === 'month') {
    a = weekStart(new Date(c.getFullYear(), c.getMonth(), 1));
    b = addDays(new Date(c.getFullYear(), c.getMonth() + 1, 0), 6);
  } else if (v === 'week') {
    a = weekStart(c);
    b = addDays(a, 6);
  }
  const want = new Set([ymOf(c), ymOf(a), ymOf(b)]);
  const main = ymOf(c);
  try {
    await Promise.all([...want].map((ym) => loadMonth(ym, force).catch((e) => {
      if (ym === main) throw e;
    })));
    render();
    renderStatus();
  } catch (e) {
    render();
    setStatus('⚠ ' + e.message, true);
  }
}

function select(d) {
  const sameRange = state.settings.view === 'month' ? ymOf(d) === ymOf(state.cursor)
    : state.settings.view === 'week' ? ymd(weekStart(d)) === ymd(weekStart(state.cursor)) : false;
  state.cursor = d;
  if (sameRange) render();
  else show();
}

function move(delta) {
  const c = state.cursor;
  const v = state.settings.view;
  if (v === 'month') {
    const m = new Date(c.getFullYear(), c.getMonth() + delta, 1);
    // 이번 달로 오면 오늘, 아니면 1일
    state.cursor = ymOf(m) === ymOf(today0()) ? today0() : m;
  } else state.cursor = addDays(c, v === 'week' ? delta * 7 : delta);
  show();
}

function setViewMode(v) {
  state.settings.view = v;
  window.cal.setSetting('view', v);
  show();
}

// ---------- 일정 쓰기/고치기 ----------
let deleteArmed = false;
function renderColors(sel) {
  $('edColors').replaceChildren(...COLORS.map((c) => {
    const b = el('button', `swatch c-${c}` + (c === sel ? ' on' : ''));
    b.type = 'button';
    b.title = COLOR_NAMES[c];
    b.dataset.color = c;
    b.onclick = () => renderColors(c);
    return b;
  }));
}
const pickedColor = () => $('edColors').querySelector('.on')?.dataset.color || 'blue';

function openEditor(ev, date) {
  state.editing = ev || null;
  const d = ymd(date || state.cursor);
  $('edHead').textContent = ev ? '일정 고치기' : '새 일정';
  $('edName').value = ev?.title || '';
  $('edStart').value = ev?.start || iso(d);
  $('edEnd').value = ev?.end || ev?.start || iso(d);
  $('edMemo').value = ev?.memo || '';
  renderColors(ev?.color || localStorage.getItem('cal-last-color') || 'blue');
  deleteArmed = false;
  $('edDelete').textContent = '삭제';
  $('edDelete').classList.toggle('hidden', !ev);
  $('menu').classList.add('hidden');
  $('editor').classList.remove('hidden');
  $('edName').focus();
}

function closeEditor() {
  $('editor').classList.add('hidden');
  state.editing = null;
}

$('edStart').onchange = () => {
  if ($('edEnd').value < $('edStart').value) $('edEnd').value = $('edStart').value;
};
$('edEnd').onchange = () => {
  if ($('edEnd').value < $('edStart').value) $('edStart').value = $('edEnd').value;
};

$('edForm').onsubmit = async (e) => {
  e.preventDefault();
  const title = $('edName').value.trim();
  if (!title) {
    $('edName').focus();
    return;
  }
  const color = pickedColor();
  localStorage.setItem('cal-last-color', color);
  const r = await window.cal.saveEvent({
    id: state.editing?.id,
    title,
    start: $('edStart').value,
    end: $('edEnd').value || $('edStart').value,
    color,
    memo: $('edMemo').value.trim(),
  });
  if (!r.ok) return setStatus('⚠ ' + r.error);
  closeEditor();
  await loadMine();
  state.cursor = parse(r.data.start.replace(/-/g, ''));
  show();
  setStatus('저장했어요');
};

$('edDelete').onclick = async () => {
  if (!state.editing) return;
  if (!deleteArmed) {
    deleteArmed = true;
    $('edDelete').textContent = '정말 삭제할까요? (한 번 더 누르기)';
    return;
  }
  const r = await window.cal.deleteEvent(state.editing.id);
  if (!r.ok) return setStatus('⚠ ' + r.error);
  closeEditor();
  await loadMine();
  render();
  setStatus('삭제했어요');
};
$('edCancel').onclick = closeEditor;
$('editor').onclick = (e) => e.target === $('editor') && closeEditor();

// ---------- 학교 ----------
function openSchoolPicker() {
  $('menu').classList.add('hidden');
  showView('viewSchool');
  $('schoolList').replaceChildren();
  $('searchMsg').textContent = '';
  $('searchInput').value = '';
  $('searchInput').focus();
}

function useSchool(school) {
  state.settings.school = school;
  state.months.clear();
  renderSchoolName();
  showView('viewCal');
  show();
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

$('btnCancelSchool').onclick = () => {
  showView('viewCal');
  render();
};
$('schoolName').onclick = openSchoolPicker;
$('btnSchool').onclick = openSchoolPicker;

// 급식 창에서 학교를 바꾸면 따라 바꾼다
window.cal.onSettingsChanged((s) => {
  if (state.settings.school?.schoolCode === s.school?.schoolCode) return;
  useSchool(s.school);
});

// ---------- 메뉴·도구 ----------
$('btnPrev').onclick = () => move(-1);
$('btnNext').onclick = () => move(1);
$('navLabel').onclick = () => select(today0());
$('viewSeg').onclick = (e) => {
  const v = e.target.closest('button')?.dataset.view;
  if (v && v !== state.settings.view) setViewMode(v);
};
$('btnAdd').onclick = () => openEditor(null, state.cursor);
$('btnMenu').onclick = (e) => {
  e.stopPropagation();
  $('optNeis').checked = state.settings.showNeis;
  $('menu').classList.toggle('hidden');
};
$('menu').onclick = (e) => e.stopPropagation();
document.addEventListener('click', () => $('menu').classList.add('hidden'));
$('optNeis').onchange = (e) => {
  state.settings.showNeis = e.target.checked;
  window.cal.setSetting('showNeis', state.settings.showNeis);
  show();
};
$('btnRefresh').onclick = () => show(true);
$('btnHide').onclick = () => window.cal.hide();

let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.cal.setPinned(!pinned);
window.cal.onPinChanged(renderPin);
window.cal.onRefresh(() => show(true));

const calVisible = () => !$('viewCal').classList.contains('hidden');
const editorOpen = () => !$('editor').classList.contains('hidden');
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (editorOpen()) closeEditor();
    else $('menu').classList.add('hidden');
    return;
  }
  if (editorOpen() || !calVisible() || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === 'ArrowLeft') move(-1);
  if (e.key === 'ArrowRight') move(1);
});

// 창 크기가 바뀌면 월간 막대 줄 수 다시 계산
let resizeRaf = 0;
window.addEventListener('resize', () => {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => calVisible() && state.settings.view === 'month' && renderMonth());
});

// ---------- 시작 ----------
async function init() {
  const r = await window.cal.settings();
  state.settings = { view: 'month', showNeis: true, ...(r.data || {}) };
  renderPin(state.settings.alwaysOnTop);
  renderSchoolName();
  showView('viewCal');
  await loadMine();
  show();
}

// 자정이 지나면 오늘 표시 갱신 (오늘을 보고 있었으면 새 날로 따라감)
let lastDay = ymd(today0());
setInterval(() => {
  const now = ymd(today0());
  if (now === lastDay) return;
  const wasToday = ymd(state.cursor) === lastDay;
  lastDay = now;
  if (wasToday) state.cursor = today0();
  if (calVisible() && !editorOpen()) show();
}, 60 * 1000);
setInterval(() => calVisible() && !editorOpen() && show(), CHECK_MS);
window.addEventListener('focus', () => calVisible() && !editorOpen() && show());

init();
