// 화면에 없는 요소를 찾으면 오류로 전체가 멈추지 않도록 빈 요소를 돌려줌 (콘솔에 경고)
const $ = (id) => document.getElementById(id) || (console.warn('missing element #' + id), document.createElement('div'));

const state = {
  lists: [],
  listId: null,
  tasks: [],
  showCompleted: false,
  sort: 'due', // 'due'(기한순) | 'manual'(Google Tasks 순서)
  clearedAt: {},
  busy: false,
};

function showView(name) {
  for (const v of ['viewSetup', 'viewLogin', 'viewTasks'])
    $(v).classList.toggle('hidden', v !== name);
  $('listSelect').classList.toggle('hidden', name !== 'viewTasks');
  $('btnLists').classList.toggle('hidden', name !== 'viewTasks');
  $('btnCompleted').classList.toggle('hidden', name !== 'viewTasks');
  if (name === 'viewTasks') renderListTabs();
  else $('listTabs').classList.add('hidden');
}

let statusTimer;
function setStatus(msg, sticky = false) {
  $('statusMsg').textContent = msg || '';
  clearTimeout(statusTimer);
  if (msg && !sticky) statusTimer = setTimeout(() => ($('statusMsg').textContent = ''), 4000);
}

async function call(promise) {
  const r = await promise;
  if (!r.ok) {
    if (r.error === 'NOT_LOGGED_IN') {
      await init();
      throw new Error(r.error);
    }
    setStatus('⚠ ' + r.error, true);
    throw new Error(r.error);
  }
  return r.data;
}

// ---------- date helpers ----------
function dueInfo(due) {
  if (!due) return null;
  const [y, m, d] = due.slice(0, 10).split('-').map(Number);
  const dueDate = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((dueDate - today) / 86400000);
  const date = `${m}/${d}` + (y !== today.getFullYear() ? ` (${y})` : '');
  // 오늘 → "오늘", 3일 이내 → "D-n · 날짜", 지난 기한 → "D+n · 날짜"(빨강)
  let label;
  if (diff === 0) label = '오늘';
  else if (diff >= 1 && diff <= 3) label = `D-${diff} · ${date}`;
  else if (diff < 0) label = `D+${-diff} · ${date}`;
  else label = date;
  return { label, diff, cls: diff < 0 ? 'overdue' : diff === 0 ? 'today' : diff <= 3 ? 'soon' : '' };
}

function fullDate(s, withTime = false) {
  if (!withTime) {
    const [y, m, d] = s.split('-').map(Number);
    s = new Date(y, m - 1, d);
  }
  const dt = new Date(s);
  return dt.toLocaleString('ko-KR', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

// ---------- rendering ----------
const expanded = new Set();
let clickTimer;
function orderTasks(tasks) {
  const byPos = (a, b) => (a.position || '').localeCompare(b.position || '');
  // 기한순: 지난 기한(오래된 것 먼저) → 오늘 → 이후 날짜 → 기한 없음(Google 순서 유지)
  const byDue = (a, b) => {
    const da = a.due ? a.due.slice(0, 10) : '9999';
    const db = b.due ? b.due.slice(0, 10) : '9999';
    return da.localeCompare(db) || byPos(a, b);
  };
  const ids = new Set(tasks.map((t) => t.id));
  const top = tasks
    .filter((t) => !t.parent || !ids.has(t.parent))
    .sort(state.sort === 'manual' ? byPos : byDue);
  const out = [];
  for (const t of top) {
    out.push(t);
    tasks.filter((c) => c.parent === t.id).sort(byPos).forEach((c) => out.push({ ...c, _child: true }));
  }
  return out;
}

function taskEl(t) {
  const li = document.createElement('li');
  li.className = 'task' + (t._child ? ' child' : '');
  if (t._tmp) {
    li.style.opacity = '0.6'; // 저장 중
    li.title = '저장 중…';
  }

  const check = document.createElement('div');
  check.className = 'check';
  check.textContent = '✓';
  check.title = t.status === 'completed' ? '미완료로 표시' : '완료로 표시';
  check.onclick = () => toggleComplete(t);

  const isOpen = expanded.has(t.id);
  if (isOpen) li.classList.add('open');

  const body = document.createElement('div');
  body.className = 'body';
  body.title = isOpen ? '클릭하여 접기 · 더블클릭하여 수정 · 오른쪽 클릭 메뉴' : '클릭하여 전체 보기 · 더블클릭하여 수정 · 오른쪽 클릭 메뉴';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = t.title || '(제목 없음)';
  body.appendChild(title);
  body.ondblclick = (e) => {
    if (e.target.closest('input,textarea')) return;
    e.stopPropagation();
    clearTimeout(clickTimer);
    window.getSelection().removeAllRanges();
    openTaskModal(t);
  };
  body.onclick = (e) => {
    if (e.target.closest('input')) return;
    if (window.getSelection().toString()) return; // 텍스트 드래그 선택 중이면 무시
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      if (expanded.has(t.id)) expanded.delete(t.id);
      else expanded.add(t.id);
      render();
    }, 220); // 더블클릭(수정)과 구분
  };

  const { start, time: dueTime, text: noteText } = splitNotes(t.notes);
  if (noteText) {
    const n = document.createElement('div');
    n.className = 'notes';
    n.textContent = noteText;
    body.appendChild(n);
  }
  if (start && t.status !== 'completed') {
    const s = document.createElement('span');
    s.className = 'due start';
    const [, sm, sd] = start.split('-').map(Number);
    s.textContent = '▶ ' + sm + '/' + sd + ' 시작';
    body.appendChild(s);
  }
  const di = t.status !== 'completed' && dueInfo(t.due);
  if (di) {
    const d = document.createElement('span');
    d.className = 'due ' + di.cls;
    d.textContent = '📅 ' + di.label + (dueTime ? ' ' + dueTime : '');
    body.appendChild(d);
  }
  if (isOpen) {
    const meta = [];
    if (t.due) meta.push('마감일: ' + fullDate(t.due.slice(0, 10)));
    if (t.completed) meta.push('완료: ' + fullDate(t.completed, true));
    if (t.updated) meta.push('수정: ' + fullDate(t.updated, true));
    const m = document.createElement('div');
    m.className = 'meta';
    m.textContent = meta.join('\n');
    body.appendChild(m);
  }

  const del = document.createElement('button');
  del.className = 'del';
  del.textContent = '✕';
  del.title = '삭제';
  del.onclick = () => removeTask(t);

  li.append(check, body, del);
  li.oncontextmenu = (e) => {
    e.preventDefault();
    showCtx(e.clientX, e.clientY, t);
  };
  return li;
}

function render() {
  const active = orderTasks(state.tasks.filter((t) => t.status !== 'completed'));
  const clearedAt = state.clearedAt[state.listId] || '';
  const allDone = state.tasks.filter((t) => t.status === 'completed');
  const done = allDone
    .filter((t) => (t.completed || '') > clearedAt)
    .sort((a, b) => (b.completed || '').localeCompare(a.completed || ''));
  const hiddenCount = allDone.length - done.length;

  $('taskList').replaceChildren(...active.map(taskEl));
  $('emptyMsg').classList.toggle('hidden', active.length > 0);

  const showDone = state.showCompleted && allDone.length > 0;
  $('completedBox').classList.toggle('hidden', !showDone);
  if (showDone) {
    $('completedCount').textContent = `완료됨 (${done.length})`;
    $('completedList').replaceChildren(...done.map(taskEl));
    $('btnClearCompleted').classList.toggle('hidden', done.length === 0);
    $('btnShowHidden').classList.toggle('hidden', hiddenCount === 0);
    $('btnShowHidden').textContent = `숨긴 항목 보기 (${hiddenCount})`;
  }
  $('btnCompleted').classList.toggle('on', state.showCompleted);
  renderListTabs(); // 추가·완료하면 탭의 동그라미 숫자도 바로 바뀜
}

function renderLists() {
  const sel = $('listSelect');
  sel.replaceChildren(
    ...state.lists.map((l) => {
      const o = document.createElement('option');
      o.value = l.id;
      o.textContent = l.title;
      return o;
    })
  );
  sel.value = state.listId;
  renderListTabs();
}

// ---------- 목록(탭) 줄 + 동그라미 숫자 ----------
// 지금 보는 목록은 화면의 할 일에서 바로 세고(추가·완료하면 곧바로 바뀜), 다른 목록은 1분에 한 번 받아 옴
let counts = {}; // listId -> { n, late }
let countsAt = 0;
const pendingOf = (tasks) => tasks.filter((t) => t.status !== 'completed');
const todayStr = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
function countOf(l) {
  if (l.id === state.listId && state.tasks.length) {
    const p = pendingOf(state.tasks);
    const today = todayStr();
    return { n: p.length, late: p.filter((t) => t.due && String(t.due).slice(0, 10) < today).length };
  }
  return counts[l.id] || { n: 0, late: 0 };
}
function renderListTabs() {
  const box = $('listTabs');
  if (state.lists.length < 2 || $('viewTasks').classList.contains('hidden')) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  const keepScroll = box.scrollLeft; // 새로 그려도 사용자가 옆으로 넘겨 둔 자리를 유지
  box.replaceChildren(
    ...state.lists.map((l) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ltab' + (l.id === state.listId ? ' on' : '');
      b.dataset.id = l.id;
      b.title = l.title;
      const name = document.createElement('span');
      name.textContent = l.title;
      b.append(name);
      const c = countOf(l);
      if (c.n > 0) {
        const badge = document.createElement('span');
        badge.className = 'badge' + (c.late ? ' late' : '');
        badge.textContent = c.n > 99 ? '99+' : String(c.n);
        badge.title = c.late ? `남은 ${c.n}개 · 기한 지남 ${c.late}개` : `남은 ${c.n}개`;
        b.append(badge);
      }
      return b;
    })
  );
  if (box.dataset.shown !== String(state.listId)) {
    box.dataset.shown = String(state.listId); // 보는 목록이 바뀐 때만 그 탭이 보이게 이동
    box.querySelector('.ltab.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  } else box.scrollLeft = keepScroll;
}
async function refreshCounts(force = false) {
  if (state.lists.length < 2) return;
  if (!force && Date.now() - countsAt < 60 * 1000) return;
  countsAt = Date.now();
  const r = await window.gt.listCounts().catch(() => null);
  if (r?.ok) {
    counts = r.data;
    renderListTabs();
  }
}
$('listTabs').onclick = (e) => {
  const id = e.target.closest('.ltab')?.dataset.id;
  if (id && id !== state.listId) switchList(id);
};
$('listTabs').addEventListener('wheel', (e) => {
  if (!e.deltaY) return;
  e.currentTarget.scrollLeft += e.deltaY; // 마우스 휠로 옆으로 넘기기
  e.preventDefault();
}, { passive: false });

// ---------- cache (창이 뜨자마자 마지막 목록을 먼저 보여 주기) ----------
const CACHE_KEY = 'tasksCache';
function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY)) || null;
  } catch {
    return null;
  }
}
function saveCache() {
  if (!state.lists.length || !state.listId) return;
  const c = readCache() || {};
  const tasks = c.tasks || {};
  tasks[state.listId] = state.tasks.filter((t) => !t._tmp);
  // 지금 있는 목록만 남김
  for (const id of Object.keys(tasks)) if (!state.lists.find((l) => l.id === id)) delete tasks[id];
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ lists: state.lists, tasks }));
  } catch {}
  // 마감 알림이 가장 최신 할 일로 계산되도록 (완료·수정·삭제 바로 반영)
  window.gt.tasksSeen?.(state.listId, tasks[state.listId].map(({ id, title, due, notes, status }) => ({ id, title, due, notes, status })));
}
function cachedTasks(listId) {
  return readCache()?.tasks?.[listId] || null;
}

// ---------- data ----------
// 사용자가 추가·완료·수정·삭제하는 중에 받은 자동 새로고침 결과는 버림(화면이 되돌아가지 않게)
let editSeq = 0;
let editsInFlight = 0;
async function mutate(fn) {
  editSeq++;
  editsInFlight++;
  let failed = false;
  try {
    await fn();
  } catch {
    failed = true;
  } finally {
    editsInFlight--;
    editSeq++;
  }
  if (failed) refreshAll(true);
  else {
    saveCache();
    // 저장 중에 버린 새로고침이 있었으면 잠시 뒤 다시 받기
    if (refreshPending && !editsInFlight) setTimeout(() => refreshAll(true), 1500);
  }
}

async function loadTasks() {
  if (!state.listId) return;
  const listId = state.listId;
  const showCompleted = state.showCompleted;
  const seq = editSeq;
  const tasks = await call(window.gt.tasks(listId, showCompleted));
  if (listId !== state.listId || showCompleted !== state.showCompleted) return; // 그사이 목록·보기가 바뀜
  if (seq !== editSeq || editsInFlight > 0) {
    refreshPending = true; // 끝나면 곧 다시 받기
    return;
  }
  state.tasks = tasks;
  render();
  saveCache();
}

// 실패하면 5초 → 15초 → 30초 → 60초 뒤 자동으로 다시 시도 (PC 켠 직후·절전 해제 직후 대비)
const RETRY_DELAYS = [5, 15, 30, 60];
const LISTS_EVERY_MS = 5 * 60 * 1000; // 목록 이름들은 가끔만 확인 (할 일은 매번)
let retryTimer = null;
let retryCount = 0;
let busySince = 0;
let listsAt = 0;
let lastSync = 0;
let refreshPending = false;

async function refreshAll(quiet = false) {
  // 이미 받는 중이면 끝난 뒤 한 번 더 (40초 넘게 멈춰 있으면 새로 시작)
  if (state.busy && Date.now() - busySince < 40 * 1000) {
    refreshPending = true;
    return;
  }
  state.busy = true;
  refreshPending = false;
  busySince = Date.now();
  clearTimeout(retryTimer);
  // 목록이 아직 하나도 없으면 조용한 새로고침이라도 진행 상황을 보여 줌
  const showProgress = !quiet || !state.lists.length || !lastSync;
  try {
    if (showProgress) setStatus(state.lists.length ? '동기화 중…' : '불러오는 중…', true);
    if (!quiet || !listsAt || Date.now() - listsAt > LISTS_EVERY_MS) {
      state.lists = await call(window.gt.lists());
      listsAt = Date.now();
      if (!state.lists.find((l) => l.id === state.listId)) {
        state.listId = state.lists[0]?.id || null;
        window.gt.setSetting('listId', state.listId);
      }
      renderLists();
    }
    await loadTasks();
    refreshCounts(!quiet); // 다른 목록의 개수도 (조용한 새로고침은 1분에 한 번만)
    retryCount = 0;
    lastSync = Date.now();
    setStatus(showProgress ? '동기화됨 ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '');
  } catch (e) {
    // 오류 내용은 call()이 표시. 로그인 문제가 아니면 잠시 뒤 다시 시도
    if (e?.message !== 'NOT_LOGGED_IN') {
      listsAt = 0; // 목록이 지워졌을 수도 있으니 다음엔 목록부터 다시
      const sec = RETRY_DELAYS[Math.min(retryCount, RETRY_DELAYS.length - 1)];
      retryCount++;
      const cur = $('statusMsg').textContent;
      setStatus(`${cur || '⚠ 불러오지 못했어요'} · ${sec}초 뒤 다시 시도`, true);
      retryTimer = setTimeout(() => refreshAll(true), sec * 1000);
    }
  } finally {
    state.busy = false;
    // 받는 동안 새로고침 요청(쪽지 동기화 등)이 또 왔으면 잠시 뒤 한 번 더
    if (refreshPending && !retryCount) setTimeout(() => refreshAll(true), 1500);
  }
}

// 창이 보이는 동안 20초마다, 숨겨져 있으면 5분마다 조용히 확인
const POLL_VISIBLE_MS = 20 * 1000;
const POLL_HIDDEN_MS = 5 * 60 * 1000;
let poll;
let pollOn = false; // 로그인되어 할 일을 보여 주는 동안만
function schedulePoll() {
  clearTimeout(poll);
  if (!pollOn) return;
  poll = setTimeout(async () => {
    if (!retryCount) await refreshAll(true); // 실패 중이면 재시도 타이머에 맡김
    schedulePoll();
  }, document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS);
}

// 창이 다시 보이거나(트레이에서 열기) 포커스되면 바로 새로고침 (3초 안에 받았으면 생략)
function refreshIfStale() {
  if ($('viewTasks').classList.contains('hidden')) return;
  if (Date.now() - lastSync > 3000) refreshAll(true);
  schedulePoll();
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshIfStale();
  else schedulePoll();
});

// 인터넷이 다시 연결되거나 PC가 절전에서 깨어나면 바로 새로고침
window.addEventListener('online', () => {
  if (!$('viewTasks').classList.contains('hidden')) refreshAll(true);
});

// ---------- actions ----------
async function toggleComplete(t) {
  if (t._tmp) return; // 아직 저장 중인 새 할 일
  const completing = t.status !== 'completed';
  const patch = completing ? { status: 'completed' } : { status: 'needsAction', completed: null };
  Object.assign(t, patch);
  if (completing) t.completed = new Date().toISOString();
  render();
  const listId = state.listId;
  await mutate(async () => {
    await call(window.gt.update(listId, t.id, patch));
    if (completing && !state.showCompleted && listId === state.listId) {
      state.tasks = state.tasks.filter((x) => x.id !== t.id);
      render();
    }
  });
}

async function removeTask(t) {
  if (t._tmp) return;
  if (!confirm(`"${t.title}" 할 일을 삭제할까요?`)) return;
  state.tasks = state.tasks.filter((x) => x.id !== t.id && x.parent !== t.id);
  render();
  const listId = state.listId;
  await mutate(() => call(window.gt.remove(listId, t.id)));
}

// ---------- 시작일·마감 시간 (Google Tasks API에는 이 칸이 없어서 세부정보 맨 앞 "[시작일 YYYY-MM-DD]" "[마감시간 HH:MM]" 줄로 저장) ----------
const META_RE = /^\[(시작일|마감시간) ([0-9:-]+)\]\n?/;
function splitNotes(n) {
  let rest = n || '';
  const out = { start: '', time: '', text: '' };
  for (let m; (m = META_RE.exec(rest)); rest = rest.slice(m[0].length)) out[m[1] === '시작일' ? 'start' : 'time'] = m[2];
  out.text = rest;
  return out;
}
const joinNotes = (start, time, text) =>
  (start ? '[시작일 ' + start + ']\n' : '') + (time ? '[마감시간 ' + time + ']\n' : '') + text;
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function koDate(s) {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  return (y !== new Date().getFullYear() ? y + '년 ' : '') + m + '월 ' + d + '일';
}
function koTime(s) {
  if (!s) return '';
  const [h, m] = s.split(':').map(Number);
  return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + ':' + String(m).padStart(2, '0');
}

// ---------- 할 일 작성·수정 팝업 ----------
let modalTask = null; // null이면 새로 추가, 아니면 수정할 할 일
function fillSelect(sel, items, value) {
  sel.replaceChildren(
    ...items.map(([v, label]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      return o;
    })
  );
  sel.value = value;
}
function fillParents() {
  // 상위 할 일은 같은 목록의 (하위가 아닌) 진행 중 할 일 중에서 고름 — 새로 만들 때만
  const same = $('mList').value === state.listId && !modalTask;
  $('mParentRow').classList.toggle('hidden', !same);
  const tops = state.tasks.filter((t) => t.status !== 'completed' && !t.parent && !t._tmp);
  fillSelect($('mParent'), [['', '없음 (일반 할 일)'], ...tops.map((t) => [t.id, t.title || '(제목 없음)'])], '');
}
// 날짜·시간 칩: 눌러서 달력/시간 선택기를 열고, 고른 값을 칩에 "12월 17일" "오후 4:30"으로 보여 줌
function refreshChips() {
  $('mStartBtn').textContent = $('mStart').value ? koDate($('mStart').value) : '시작일 추가';
  $('mDueBtn').textContent = $('mDue').value ? koDate($('mDue').value) : '마감일 추가';
  $('mStartBtn').classList.toggle('set', !!$('mStart').value);
  $('mDueBtn').classList.toggle('set', !!$('mDue').value);
  $('mStartClear').classList.toggle('hidden', !$('mStart').value);
  $('mDueClear').classList.toggle('hidden', !$('mDue').value);
  const hasDue = !!$('mDue').value;
  $('mAllDayRow').classList.toggle('hidden', !hasDue);
  const allDay = $('mAllDay').checked;
  $('mTimeBtn').classList.toggle('hidden', !hasDue || allDay);
  $('mTimeBtn').textContent = $('mTime').value ? koTime($('mTime').value) : '시간 선택';
  $('mTimeBtn').classList.toggle('set', !!$('mTime').value);
}
function pick(btnId, inputId) {
  $(btnId).onclick = () => {
    try { $(inputId).showPicker(); } catch { $(inputId).focus(); }
  };
  $(inputId).onchange = refreshChips;
}
pick('mStartBtn', 'mStart');
pick('mDueBtn', 'mDue');
pick('mTimeBtn', 'mTime');
$('mAllDay').onchange = () => {
  if (!$('mAllDay').checked && !$('mTime').value) $('mTime').value = '09:00';
  refreshChips();
};
$('mStartClear').onclick = () => { $('mStart').value = ''; refreshChips(); };
$('mDueClear').onclick = () => { $('mDue').value = ''; $('mTime').value = ''; $('mAllDay').checked = true; refreshChips(); };
$('mClose').onclick = () => closeTaskModal();

function openTaskModal(t) {
  if (t?._tmp) return; // 아직 저장 중
  closeCtx();
  modalTask = t || null;
  const { start, time, text } = splitNotes(t?.notes);
  $('mTitle').value = t?.title || '';
  $('mNotes').value = text;
  $('mStart').value = start;
  $('mDue').value = t?.due ? t.due.slice(0, 10) : '';
  $('mTime').value = time;
  $('mAllDay').checked = !time;
  refreshChips();
  fillSelect($('mList'), state.lists.map((l) => [l.id, l.title]), state.listId);
  fillParents();
  $('taskModal').classList.remove('hidden');
  $('mTitle').focus();
  $('mTitle').select();
}
function closeTaskModal() {
  $('taskModal').classList.add('hidden');
  modalTask = null;
}
$('addTitle').onclick = () => state.listId && openTaskModal(null);
$('addTitle').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (state.listId) openTaskModal(null);
  }
};
$('mList').onchange = fillParents;
$('taskModal').onmousedown = (e) => {
  if (e.target === $('taskModal')) closeTaskModal(); // 바깥 클릭
};
$('taskModal').onkeydown = (e) => {
  if (e.key === 'Escape') closeTaskModal();
  if (e.key === 'Enter' && e.ctrlKey) $('taskForm').requestSubmit();
};
$('taskForm').onsubmit = async (e) => {
  e.preventDefault();
  const title = $('mTitle').value.trim();
  if (!title) return $('mTitle').focus();
  const due = $('mDue').value;
  const f = {
    title,
    notes: $('mNotes').value.trim(),
    start: $('mStart').value,
    due,
    time: due && !$('mAllDay').checked ? $('mTime').value : '',
    listId: $('mList').value,
    parent: $('mParentRow').classList.contains('hidden') ? '' : $('mParent').value,
  };
  if (f.start && f.due && f.start > f.due) {
    setStatus('⚠ 시작일이 마감일보다 늦어요');
    return;
  }
  const target = modalTask;
  closeTaskModal();
  if (target) await saveEdit(target, f);
  else await addNew(f);
};

async function addNew({ title, notes, start, due, time, listId: toListId, parent }) {
  if (!state.listId) return;
  const task = { title };
  const n = joinNotes(start, time, notes);
  if (n) task.notes = n;
  if (due) task.due = due + 'T00:00:00.000Z';
  const listId = toListId || state.listId;
  if (listId !== state.listId) {
    // 다른 목록에 만들기: 화면은 그대로 두고 저장만
    await mutate(async () => {
      await call(window.gt.add(listId, task));
      setStatus('「' + (state.lists.find((l) => l.id === listId)?.title || '') + '」 목록에 추가했어요');
    });
    return;
  }
  if (parent) task.parent = parent;
  // 저장을 기다리지 않고 바로 화면에 보여 줌 (Google처럼 맨 위에)
  const tmp = { ...task, id: 'tmp-' + Date.now(), status: 'needsAction', position: '', _tmp: true };
  state.tasks.push(tmp);
  render();
  await mutate(async () => {
    try {
      const created = await call(window.gt.add(listId, task));
      if (listId === state.listId) state.tasks = state.tasks.map((x) => (x === tmp ? created : x));
    } finally {
      state.tasks = state.tasks.filter((x) => x !== tmp); // 실패하면 임시 항목 제거
      if (listId === state.listId) render();
    }
  });
}

async function saveEdit(t, { title, notes, start, due, time, listId: toListId }) {
  const dueIso = due ? due + 'T00:00:00.000Z' : null;
  const fullNotes = joinNotes(start, time, notes);
  const moving = toListId && toListId !== state.listId;
  const same = !moving && title === (t.title || '') && fullNotes === (t.notes || '') &&
    dueIso === (t.due ? t.due.slice(0, 10) + 'T00:00:00.000Z' : null);
  if (same) return;
  t.title = title;
  t.notes = fullNotes || undefined;
  if (dueIso) t.due = dueIso;
  else delete t.due;
  if (moving) return moveTask(t, state.lists.find((l) => l.id === toListId)); // 바뀐 내용 그대로 새 목록으로
  render();
  const listId = state.listId;
  await mutate(() => call(window.gt.update(listId, t.id, { title, notes: fullNotes || null, due: dueIso })));
}

// ---------- 오른쪽 클릭 메뉴 ----------
function closeCtx() {
  $('ctxMenu').classList.add('hidden');
}
function showMenu(x, y, items) {
  const menu = $('ctxMenu');
  menu.replaceChildren(
    ...items.map((it) => {
      const li = document.createElement('li');
      li.textContent = it.label;
      li.className = (it.head ? 'head ' : '') + (it.sub ? 'sub ' : '') + (it.danger ? 'danger' : '');
      if (it.run) li.onclick = () => { closeCtx(); it.run(); };
      return li;
    })
  );
  menu.classList.remove('hidden');
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
  menu.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
}
function showCtx(x, y, t) {
  if (t._tmp) return;
  const items = [
    { label: '✎ 수정', run: () => openTaskModal(t) },
    { label: t.status === 'completed' ? '↩ 미완료로 표시' : '✓ 완료로 표시', run: () => toggleComplete(t) },
  ];
  const others = state.lists.filter((l) => l.id !== state.listId);
  if (others.length) {
    items.push({ label: '📂 다른 목록으로 옮기기', head: true });
    for (const l of others) items.push({ label: l.title, sub: true, run: () => moveTask(t, l) });
  }
  items.push({ label: '🗑 삭제', danger: true, run: () => removeTask(t) });
  showMenu(x, y, items);
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest?.('#ctxMenu')) closeCtx(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCtx(); });
window.addEventListener('blur', closeCtx);
$('taskList').addEventListener('scroll', closeCtx);

async function moveTask(t, toList) {
  if (!toList || t._tmp || toList.id === state.listId) return;
  const fromId = state.listId;
  const children = state.tasks.filter((x) => x.parent === t.id);
  state.tasks = state.tasks.filter((x) => x.id !== t.id && x.parent !== t.id);
  render();
  await mutate(async () => {
    // 새 목록에 먼저 만든 뒤 원래 것을 지움 (실패해도 할 일이 사라지지 않게)
    for (const x of [t, ...children]) {
      const task = { title: x.title || '' };
      if (x.notes) task.notes = x.notes;
      if (x.due) task.due = x.due;
      if (x.status === 'completed') task.status = 'completed';
      await call(window.gt.add(toList.id, task));
      await call(window.gt.remove(fromId, x.id));
    }
    setStatus('「' + toList.title + '」 목록으로 옮겼어요');
  });
}

// ---------- 목록(상단 탭) 만들기·이름 바꾸기·삭제 ----------
let listModalMode = null; // 'add' | 'rename'
function openListModal(mode) {
  listModalMode = mode;
  $('lHead').textContent = mode === 'add' ? '새 목록 만들기' : '목록 이름 바꾸기';
  $('lName').value = mode === 'rename' ? state.lists.find((l) => l.id === state.listId)?.title || '' : '';
  $('listModal').classList.remove('hidden');
  $('lName').focus();
  $('lName').select();
}
function closeListModal() {
  $('listModal').classList.add('hidden');
  listModalMode = null;
}
$('lCancel').onclick = closeListModal;
$('listModal').onmousedown = (e) => {
  if (e.target === $('listModal')) closeListModal();
};
$('listModal').onkeydown = (e) => {
  if (e.key === 'Escape') closeListModal();
};
$('listForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('lName').value.trim();
  if (!name) return $('lName').focus();
  const mode = listModalMode;
  closeListModal();
  try {
    if (mode === 'add') {
      const l = await call(window.gt.addList(name));
      state.listId = l.id;
      window.gt.setSetting('listId', state.listId);
      state.tasks = [];
    } else {
      await call(window.gt.renameList(state.listId, name));
    }
    listsAt = 0;
    await refreshAll();
    setStatus(mode === 'add' ? '「' + name + '」 목록을 만들었어요' : '이름을 바꿨어요');
  } catch {}
};
async function deleteCurrentList() {
  const l = state.lists.find((x) => x.id === state.listId);
  if (!l) return;
  if (!confirm('「' + l.title + '」 목록을 삭제할까요?\n목록 안의 할 일이 모두 지워져요.')) return;
  try {
    await call(window.gt.deleteList(l.id));
    state.listId = state.lists.find((x) => x.id !== l.id)?.id || null;
    window.gt.setSetting('listId', state.listId);
    state.tasks = cachedTasks(state.listId) || [];
    listsAt = 0;
    await refreshAll();
    setStatus('「' + l.title + '」 목록을 삭제했어요');
  } catch {}
}
$('btnLists').onclick = (e) => {
  e.stopPropagation();
  const r = $('btnLists').getBoundingClientRect();
  showMenu(r.left, r.bottom + 4, [
    { label: '＋ 새 목록 만들기', run: () => openListModal('add') },
    { label: '✎ 이 목록 이름 바꾸기', run: () => openListModal('rename') },
    { label: '🗑 이 목록 삭제', danger: true, run: deleteCurrentList },
  ]);
};

async function switchList(id) {
  state.listId = id;
  $('listSelect').value = id;
  window.gt.setSetting('listId', state.listId);
  state.tasks = cachedTasks(state.listId) || []; // 저장해 둔 것 먼저 보여 주고 새로 받기
  render();
  renderListTabs();
  await loadTasks().catch(() => {});
}
$('listSelect').onchange = (e) => switchList(e.target.value);

$('btnCompleted').onclick = async () => {
  state.showCompleted = !state.showCompleted;
  window.gt.setSetting('showCompleted', state.showCompleted);
  await loadTasks().catch(() => {});
};

function renderSort() {
  const due = state.sort !== 'manual';
  $('btnSort').classList.toggle('on', due);
  $('btnSort').title = due
    ? '정렬: 기한순 (급한 할 일이 위로) — 클릭하면 Google Tasks 순서로'
    : '정렬: Google Tasks 순서 — 클릭하면 기한순으로';
}
$('btnSort').onclick = () => {
  state.sort = state.sort === 'manual' ? 'due' : 'manual';
  window.gt.setSetting('taskSort', state.sort);
  renderSort();
  render();
  setStatus(state.sort === 'manual' ? 'Google Tasks 순서로 보기' : '기한순으로 보기');
};

$('btnClearCompleted').onclick = async () => {
  // Google 쪽에도 숨김 처리 (Google Tasks 앱과 일치시키기)
  try {
    await call(window.gt.clearCompleted(state.listId));
  } catch {}
  // API는 앱에서 완료한 할 일과 숨긴 할 일을 구분할 수 없어서, 숨긴 시각을 기억해 그 이전 완료 항목은 표시하지 않음
  state.clearedAt[state.listId] = new Date().toISOString();
  window.gt.setSetting('clearedAt', state.clearedAt);
  render();
  setStatus('완료된 할 일을 숨겼습니다');
};

let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.gt.setPinned(!pinned);
window.gt.onPinChanged(renderPin);

$('btnShowHidden').onclick = () => {
  delete state.clearedAt[state.listId];
  window.gt.setSetting('clearedAt', state.clearedAt);
  render();
};

function showUpdate(v) {
  if (!v) return;
  $('btnUpdate').textContent = `🔄 새 버전 v${v} — 지금 업데이트`;
  $('btnUpdate').classList.remove('hidden');
}
$('btnUpdate').onclick = () => window.gt.installUpdate();
window.gt.onUpdateReady(showUpdate);
window.gt.updateState().then((r) => r.ok && showUpdate(r.data));

$('btnRefresh').onclick = () => { state.busy = false; retryCount = 0; refreshAll(); };
// ---------- 설정: 모든 위젯 공통 설정 창 (탭으로 위젯별 설정) ----------
$('btnSettings').onclick = () => window.gt.openSettings('tasks');
$('btnHide').onclick = () => window.gt.hide();
$('btnRecheck').onclick = () => init();

$('btnLogin').onclick = async () => {
  $('loginMsg').textContent = '브라우저에서 로그인을 진행해 주세요…';
  $('btnLogin').disabled = true;
  const r = await window.gt.login();
  $('btnLogin').disabled = false;
  if (r.ok) {
    $('loginMsg').textContent = '';
    init();
  } else {
    $('loginMsg').textContent = '실패: ' + r.error;
  }
};

// 로그인 없이 이 PC에만 저장해서 쓰기 (main이 바꾼 뒤 auth-changed를 보내 화면이 다시 시작됨)
for (const id of ['btnLocal', 'btnLocalSetup']) $(id).onclick = () => window.gt.setTaskSource('local');

window.gt.onRefresh(() => refreshAll(true)); // 쪽지 동기화·트레이 새로고침·절전 해제
window.gt.onAuthChanged(() => init());

// ---------- boot ----------
async function init() {
  pollOn = false;
  clearTimeout(poll);
  const r = await window.gt.status();
  const s = r.data;
  state.listId = s.settings.listId;
  state.showCompleted = s.settings.showCompleted;
  state.clearedAt = s.settings.clearedAt || {};
  state.sort = s.settings.taskSort === 'manual' ? 'manual' : 'due';
  // 할 일 저장 위치(Google ↔ 이 PC)가 바뀌었으면 저장해 둔 목록·할 일은 버림 (서로 다른 곳의 것이라)
  if (localStorage.getItem('tasksSource') !== (s.taskSource || 'google')) {
    localStorage.removeItem(CACHE_KEY);
    state.lists = [];
    state.tasks = [];
    lastSync = 0;
    localStorage.setItem('tasksSource', s.taskSource || 'google');
  }
  renderSort();
  renderPin(s.settings.alwaysOnTop);

  if (!s.hasCredentials) {
    $('credPaths').replaceChildren(
      ...s.credentialPaths.map((p) => {
        const li = document.createElement('li');
        li.textContent = p;
        return li;
      })
    );
    showView('viewSetup');
    return;
  }
  if (!s.loggedIn) {
    localStorage.removeItem(CACHE_KEY); // 로그아웃하면 저장해 둔 할 일도 지움
    state.lists = [];
    state.tasks = [];
    lastSync = 0;
    showView('viewLogin');
    return;
  }
  showView('viewTasks');
  // 마지막으로 받은 목록·할 일을 먼저 그리고, 뒤에서 새로 받아 바꿈
  const c = readCache();
  if (!state.lists.length && c?.lists?.length) {
    state.lists = c.lists;
    if (!state.lists.find((l) => l.id === state.listId)) state.listId = state.lists[0].id;
    state.tasks = cachedTasks(state.listId) || [];
    renderLists();
    render();
  }
  pollOn = true;
  await refreshAll();
  schedulePoll();
}

window.addEventListener('focus', refreshIfStale);

init();
