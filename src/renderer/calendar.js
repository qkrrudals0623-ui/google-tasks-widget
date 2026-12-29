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
  gcal: null, // Google 캘린더 연동 상태 { enabled, busy, loggedIn, last }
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
const timeText = (t) => (t?.start ? t.start + (t.end ? '~' + t.end : '') : ''); // "14:00~15:00"
const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
// 한 주의 시작: 설정(weekStart)에 따라 월요일(기본) 또는 일요일부터
const weekStart = (d) => addDays(d, state.settings?.weekStart === 'sun' ? -d.getDay() : -((d.getDay() + 6) % 7));
// 요일 머리줄 (월~일 또는 일~토 순서로 다시 그림)
function renderWeekdays() {
  const order = state.settings?.weekStart === 'sun' ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
  for (const box of document.querySelectorAll('.weekdays')) {
    box.replaceChildren(...order.map((i) => el('span', i === 6 ? 'sat' : i === 0 ? 'sun' : '', WD[i])));
  }
}
const WD_FULL = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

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
      time: e.time?.start ? e.time : null,
      ev: e,
    }))
    .filter((x) => x.start <= to && x.end >= from);
  let neis = [];
  if (state.settings.showNeis) {
    const raw = [...state.months.values()].flatMap((m) => m.events);
    neis = mergeNeis(raw).filter((x) => x.start <= to && x.end >= from);
  }
  // 긴 일정 먼저, 같은 길이면 하루 종일 → 시간 순, 그다음 내 일정 먼저
  return [...mine, ...neis].sort((a, b) =>
    a.start.localeCompare(b.start) || daysBetween(b.start, b.end) - daysBetween(a.start, a.end) ||
    (a.time?.start || '').localeCompare(b.time?.start || '') || b.mine - a.mine
  );
}

// ---------- D-day: 내가 고른 일정 + 학사일정의 방학·시험 등 (같은 종류는 가장 가까운 하나만), 최대 3개 ----------
const DDAY_RE = /방학|개학|졸업|종업|고사|시험|수학여행|수련회|체육대회|축제|현장체험|입학/;
const ddayGroup = (t) => (/방학/.test(t) ? '방학' : /개학/.test(t) ? '개학' : /고사|시험/.test(t) ? '시험' : t);
function ddayItems() {
  const today = ymd(today0());
  const mine = state.mine
    .filter((e) => e.dday && (e.end || e.start).replace(/-/g, '') >= today)
    .map((e) => ({ title: e.title, start: e.start.replace(/-/g, ''), end: (e.end || e.start).replace(/-/g, '') }))
    .sort((a, b) => a.start.localeCompare(b.start));
  const auto = [];
  if (state.settings.ddayAuto !== false && state.settings.showNeis && state.settings.school) {
    const limit = ymd(addDays(today0(), 92));
    const seen = new Set();
    for (const x of mergeNeis([...state.months.values()].flatMap((m) => m.events))) {
      if (x.start < today || x.start > limit || !DDAY_RE.test(x.title)) continue;
      const g = ddayGroup(x.title);
      if (seen.has(g)) continue;
      seen.add(g);
      auto.push({ title: x.title, start: x.start, end: x.end });
    }
  }
  return [...mine.slice(0, 3), ...auto].slice(0, 3).sort((a, b) => a.start.localeCompare(b.start));
}
function renderDday() {
  const bar = $('ddayBar');
  const items = state.settings.dday === false ? [] : ddayItems();
  bar.classList.toggle('hidden', !items.length);
  const today = ymd(today0());
  bar.replaceChildren(...items.map((it) => {
    const n = daysBetween(today, it.start);
    const b = el('button', 'dd' + (n <= 7 ? ' soon' : ''));
    b.type = 'button';
    b.append(el('span', 'dd-t', it.title), el('b', 'dd-n', n > 0 ? `D-${n}` : n === 0 ? 'D-DAY' : '진행 중'));
    b.title = `${it.title} · ${short(it.start)}` + (it.end !== it.start ? ` ~ ${short(it.end)}` : '');
    b.onclick = () => select(parse(it.start));
    return b;
  }));
}

// 그날이 휴일인지 (나이스 공휴일·휴업일)
function isHolidayNeis(ds) {
  return state.months.get(ds.slice(0, 6))?.events.some((e) => e.date === ds && e.holiday);
}

// ---------- 그리기 ----------
// 일간(작은 정사각형) · 주간(넓고 낮은 줄) · 월간(큰 달력: 날짜 밑 색 줄, 고른 주만 글자)
function renderSchoolName() {
  const s = state.settings.school;
  $('menuSchool').textContent = s ? `학교 변경 (${s.name})` : '학교 선택';
}

function renderNav() {
  const v = state.settings.view;
  const c = state.cursor;
  const sameYear = c.getFullYear() === today0().getFullYear();
  $('navLabel').textContent = (sameYear ? '' : `${c.getFullYear()}년 `) + `${c.getMonth() + 1}월`;
  for (const b of $('viewSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.view === v);
  $('monthView').classList.toggle('hidden', v !== 'month');
  $('weekView').classList.toggle('hidden', v !== 'week');
  $('dayView').classList.toggle('hidden', v !== 'day');
  $('btnPrev').title = v === 'month' ? '이전 달' : v === 'week' ? '이전 주' : '전날';
  $('btnNext').title = v === 'month' ? '다음 달' : v === 'week' ? '다음 주' : '다음 날';
}

function dayClasses(cell, d) {
  const ds = ymd(d);
  if (d.getDay() === 0 || isHolidayNeis(ds)) cell.classList.add('red');
  else if (d.getDay() === 6) cell.classList.add('sat');
  if (ds === ymd(today0())) cell.classList.add('today');
  if (ds === ymd(state.cursor)) cell.classList.add('selected');
}

function itemTip(it) {
  return it.title + (it.start !== it.end ? `\n${short(it.start)} ~ ${short(it.end)}` : '') +
    (it.time ? `\n${timeText(it.time)}` : '') +
    (it.memo && it.memo !== it.title ? `\n${it.memo}` : '') + (it.mine ? '' : '\n(나이스 학사일정)');
}

function onItemClick(it, day) {
  return (e) => {
    e.stopPropagation();
    if (it.mine) openEditor(it.ev);
    else select(day);
  };
}

// 한 주(월~일 또는 일~토) 줄. mode = 'text'(일정 글자) | 'line'(색 줄), withTime = 시간 일정 앞에 "14:00" 붙이기(주간)
function weekRow(ws, mode, lanes, curMonth, showAll = false, withTime = false) {
  const wsS = ymd(ws), weS = ymd(addDays(ws, 6));
  const row = el('div', 'week mode-' + mode);
  const laneH = mode === 'text' ? 15 : 5;
  row.style.gridTemplateRows = `24px repeat(${Math.max(lanes, 1)}, ${laneH}px) 1fr`;
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    const cell = el('div', 'cell');
    cell.style.gridColumn = String(i + 1);
    cell.style.gridRow = '1 / -1';
    if (curMonth != null && d.getMonth() !== curMonth) cell.classList.add('other');
    dayClasses(cell, d);
    cell.append(el('span', 'num', String(d.getDate())));
    cell.onclick = () => select(d);
    cell.ondblclick = () => openEditor(null, d);
    row.append(cell);
  }
  const segs = itemsIn(wsS, weS).map((it) => {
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
  if (showAll && laneEnd.length > lanes) {
    // 일정이 많은 주도 전부 보이게: 줄 수를 늘리고 그만큼 행 높이를 키움
    lanes = laneEnd.length;
    row.style.gridTemplateRows = `24px repeat(${lanes}, ${laneH}px) 1fr`;
    row.style.minHeight = `${26 + lanes * (laneH + 2)}px`;
  }
  const shown = laneEnd.length <= lanes ? lanes : Math.max(lanes - 1, 0);
  const hidden = Array(7).fill(0);
  for (const sg of segs) {
    if (sg.lane >= shown) {
      for (let k = sg.col; k < sg.col + sg.span; k++) hidden[k]++;
      continue;
    }
    const day = addDays(ws, sg.col);
    const label = (withTime && sg.it.time && sg.span === 1 ? sg.it.time.start + ' ' : '') + sg.it.title;
    const b = el('div', `${mode === 'text' ? 'txt' : 'line'} c-${sg.it.color}`, mode === 'text' ? label : null);
    if (sg.contL) b.classList.add('cont-l');
    if (sg.contR) b.classList.add('cont-r');
    if (!sg.it.mine) b.classList.add('neis');
    if (mode === 'text' && sg.span > 1) b.classList.add('multi');
    b.title = itemTip(sg.it);
    b.style.gridColumn = `${sg.col + 1} / span ${sg.span}`;
    b.style.gridRow = String(sg.lane + 2);
    b.onclick = onItemClick(sg.it, day);
    b.ondblclick = (e) => e.stopPropagation();
    row.append(b);
  }
  hidden.forEach((n, k) => {
    if (!n) return;
    const m = el('div', 'more', `+${n}`);
    m.style.gridColumn = String(k + 1);
    m.style.gridRow = String(shown + 2);
    m.onclick = (e) => {
      e.stopPropagation();
      select(addDays(ws, k));
    };
    row.append(m);
  });
  return row;
}

// 월간: 모든 주를 같은 높이로, 설정에 따라 일정 제목(기본) 또는 색 줄로 표시. 클릭해도 배치는 그대로.
function renderMonth() {
  const c = state.cursor;
  const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const last = new Date(c.getFullYear(), c.getMonth() + 1, 0);
  const start = weekStart(first);
  const weeks = Math.round((weekStart(last) - start) / (7 * 86400000)) + 1;
  const H = $('grid').clientHeight || 360;
  const unit = H / weeks;
  const mode = state.settings.monthStyle === 'line' ? 'line' : 'text';
  const lanes = mode === 'line'
    ? Math.max(1, Math.min(4, Math.floor((unit - 26) / 5)))
    : Math.max(1, Math.floor((unit - 26) / 15));
  const rows = [];
  for (let w = 0; w < weeks; w++) {
    const row = weekRow(addDays(start, w * 7), mode, lanes, c.getMonth(), mode === 'text');
    row.style.flex = '1';
    rows.push(row);
  }
  $('grid').replaceChildren(...rows);
}

// 주간: 넓은 한 줄, 날짜 밑에 일정 글자
function renderWeek() {
  const H = $('weekGrid').clientHeight || 160;
  const lanes = Math.max(1, Math.floor((H - 26) / 15));
  const row = weekRow(weekStart(state.cursor), 'text', lanes, null, true, true);
  row.style.flex = '1';
  $('weekGrid').replaceChildren(row);
}

// 일간: 요일 + 큰 날짜 + 그날 일정
function renderDay() {
  const d = state.cursor;
  const ds = ymd(d);
  const isToday = ds === ymd(today0());
  $('dayWd').textContent = WD_FULL[d.getDay()] + (isToday ? ' · 오늘' : '');
  $('dayNum').textContent = String(d.getDate());
  const red = d.getDay() === 0 || isHolidayNeis(ds);
  $('dayNum').className = 'day-num' + (red ? ' red' : d.getDay() === 6 ? ' sat' : '');
  const its = itemsIn(ds, ds);
  const list = $('dayList');
  if (!its.length) {
    list.replaceChildren(el('li', 'muted empty', '일정 없음 · ＋로 추가'));
    return;
  }
  list.replaceChildren(...its.map((it) => {
    const li = el('li', `event c-${it.color}` + (it.mine ? ' mine' : ''));
    const what = el('div', 'what', it.title);
    if (it.grades?.length) what.append(el('span', 'tag', it.grades.join('·') + '학년'));
    li.append(what);
    const sub = [];
    if (it.start !== it.end) sub.push(`${short(it.start)} ~ ${short(it.end)}` + (it.time ? ' ' + timeText(it.time) : ''));
    else sub.push(it.time ? timeText(it.time) : '하루 종일');
    if (!it.mine) sub.push('나이스 학사일정');
    else if (it.memo) sub.push(it.memo);
    li.append(el('div', 'sub', sub.join(' · ')));
    li.title = itemTip(it);
    if (it.mine) li.onclick = () => openEditor(it.ev);
    return li;
  }));
}

function render() {
  renderNav();
  renderDday(); // 달력 높이 계산 전에 (D-day 줄 높이만큼 달력이 줄어듦)
  const v = state.settings.view;
  if (v === 'month') renderMonth();
  if (v === 'week') renderWeek();
  if (v === 'day') renderDay();
}

// Google 캘린더 동기화 상태 (아래 줄 끝에 짧게)
function gcalText() {
  const g = state.gcal;
  if (!g?.enabled) return '';
  if (g.busy) return '☁ 동기화 중…';
  if (!g.loggedIn) return '☁ 로그인 필요';
  if (g.last && !g.last.ok) return '☁ ⚠ ' + g.last.error;
  if (!g.last?.at) return '☁';
  const t = new Date(g.last.at);
  return `☁ ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}
function renderStatus() {
  let neis = '';
  if (!state.settings.showNeis) neis = '';
  else if (!state.settings.school) neis = '⚙에서 학교를 고르면 학사일정도 보여요';
  else {
    const data = state.months.get(ymOf(state.cursor));
    if (data) {
      const t = new Date(data.fetchedAt);
      const when = `${t.getMonth() + 1}/${t.getDate()} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
      neis = data.stale ? `⚠ ${data.error} · 학사일정 ${when} 저장본` : `학사일정 업데이트 ${when}`;
    }
  }
  const text = [neis, gcalText()].filter(Boolean).join(' · ');
  setStatus(text, true);
  $('statusMsg').title = text;
}
function renderGcal(g) {
  state.gcal = g || null;
  $('btnGSync').classList.toggle('hidden', !g?.enabled);
  renderStatus();
}

// 보이는 기간의 나이스 학사일정 불러오기
async function show(force = false) {
  render();
  if (!state.settings.showNeis || !state.settings.school) return renderStatus();
  loadDdayMonths();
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

// 학사일정 자동 D-day용: 오늘이 있는 달부터 석 달 치를 미리 받아 둠 (main이 12시간 동안 저장해 둠)
function loadDdayMonths() {
  if (state.settings.dday === false || state.settings.ddayAuto === false) return;
  const t = today0();
  const want = [0, 1, 2].map((k) => ymOf(new Date(t.getFullYear(), t.getMonth() + k, 1))).filter((ym) => !state.months.has(ym));
  if (!want.length) return;
  Promise.all(want.map((ym) => loadMonth(ym).catch(() => {}))).then(() => {
    if (calVisible() && !editorOpen()) render();
  });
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
  const timed = !!ev?.time?.start;
  $('edAllDay').checked = !timed;
  $('edTimeStart').value = ev?.time?.start || '';
  $('edTimeEnd').value = ev?.time?.end || '';
  $('edTimes').classList.toggle('hidden', !timed);
  $('edDday').checked = !!ev?.dday;
  const note = !ev?.googleId ? '' : ev.recurring
    ? '구글 캘린더의 반복 일정이에요 — 고치거나 지우면 이날 하루만 바뀌어요'
    : '구글 캘린더와 연결된 일정이에요 — 고치거나 지우면 구글에도 똑같이 바뀌어요';
  $('edNote').textContent = note;
  $('edNote').classList.toggle('hidden', !note);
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
// 하루 종일을 끄면 시각 칸 (처음엔 다음 정시 ~ 1시간 뒤)
const addHour = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${pad(Math.min(23, h + 1))}:${pad(h + 1 > 23 ? 59 : m)}`;
};
$('edAllDay').onchange = () => {
  const timed = !$('edAllDay').checked;
  $('edTimes').classList.toggle('hidden', !timed);
  if (timed && !$('edTimeStart').value) {
    $('edTimeStart').value = `${pad(Math.min(22, new Date().getHours() + 1))}:00`;
    $('edTimeEnd').value = addHour($('edTimeStart').value);
  }
};
$('edTimeStart').onchange = () => {
  const s = $('edTimeStart').value;
  if (s && $('edStart').value === $('edEnd').value && (!$('edTimeEnd').value || $('edTimeEnd').value <= s)) $('edTimeEnd').value = addHour(s);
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
  const timed = !$('edAllDay').checked && $('edTimeStart').value;
  const r = await window.cal.saveEvent({
    id: state.editing?.id,
    title,
    start: $('edStart').value,
    end: $('edEnd').value || $('edStart').value,
    time: timed ? { start: $('edTimeStart').value, end: $('edTimeEnd').value || '' } : null,
    color,
    memo: $('edMemo').value.trim(),
    dday: $('edDday').checked,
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
// 바깥(어두운 곳)을 누르면 닫기. ※ false를 돌려주면 안쪽 체크박스 클릭까지 취소되므로 값을 돌려주지 않음
$('editor').onclick = (e) => {
  if (e.target === $('editor')) closeEditor();
};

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
$('btnSchool').onclick = openSchoolPicker;

// 급식 창에서 학교를 바꾸면 따라 바꾼다 / 설정 창에서 D-day를 켜고 끄면 반영
window.cal.onSettingsChanged((s) => {
  state.settings.dday = s.dday;
  state.settings.ddayAuto = s.ddayAuto;
  if (s.weekStart && s.weekStart !== state.settings.weekStart) {
    state.settings.weekStart = s.weekStart; // 설정 창에서 「일요일부터」를 바꿈
    renderWeekdays();
  }
  if (s.gcal) renderGcal(s.gcal);
  if (state.settings.school?.schoolCode !== s.school?.schoolCode) return useSchool(s.school);
  if (calVisible() && !editorOpen()) show();
});
// Google 캘린더에서 바뀐 일정이 들어옴 / 동기화 상태
window.cal.onEventsChanged(async () => {
  await loadMine();
  if (calVisible() && !editorOpen()) render();
});
window.cal.onGcalChanged(renderGcal);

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
  $('optMonthText').checked = state.settings.monthStyle !== 'line';
  $('optDday').checked = state.settings.dday !== false;
  $('optWeekSun').checked = state.settings.weekStart === 'sun';
  $('menu').classList.toggle('hidden');
};
$('optDday').onchange = (e) => {
  state.settings.dday = e.target.checked;
  window.cal.setSetting('dday', state.settings.dday);
  show();
};
$('optWeekSun').onchange = (e) => {
  state.settings.weekStart = e.target.checked ? 'sun' : 'mon';
  window.cal.setSetting('weekStart', state.settings.weekStart);
  renderWeekdays();
  show();
};
$('btnGSync').onclick = () => {
  $('menu').classList.add('hidden');
  window.cal.gcalSync();
};
$('menu').onclick = (e) => e.stopPropagation();
$('btnOpenSettings').onclick = () => { $('menu').classList.add('hidden'); window.gt.openSettings('calendar'); };
document.addEventListener('click', () => $('menu').classList.add('hidden'));
$('optNeis').onchange = (e) => {
  state.settings.showNeis = e.target.checked;
  window.cal.setSetting('showNeis', state.settings.showNeis);
  show();
};
$('optMonthText').onchange = (e) => {
  state.settings.monthStyle = e.target.checked ? 'text' : 'line';
  window.cal.setSetting('monthStyle', state.settings.monthStyle);
  render();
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
  resizeRaf = requestAnimationFrame(() => calVisible() && !editorOpen() && render());
});

// ---------- 시작 ----------
async function init() {
  const r = await window.cal.settings();
  state.settings = { view: 'month', showNeis: true, ...(r.data || {}) };
  renderWeekdays();
  renderPin(state.settings.alwaysOnTop);
  renderSchoolName();
  showView('viewCal');
  state.gcal = state.settings.gcal || null;
  $('btnGSync').classList.toggle('hidden', !state.gcal?.enabled);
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
window.addEventListener('focus', () => {
  if (calVisible() && !editorOpen()) show();
  if (state.gcal?.enabled) window.cal.gcalPoke(); // Google 캘린더도 (1분에 한 번까지)
});

init();
