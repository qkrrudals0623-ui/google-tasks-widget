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

let currentView = null;
let viewBeforeSettings = null;
function showView(name) {
  // 설정 화면을 보고 있는 동안 다른 화면 전환은 기억만 해 두었다가 닫을 때 적용
  if (currentView === 'viewSettings' && name !== 'viewSettings') {
    viewBeforeSettings = name;
    return;
  }
  currentView = name;
  for (const v of ['viewSetup', 'viewLogin', 'viewTasks', 'viewSettings'])
    $(v).classList.toggle('hidden', v !== name);
  $('listSelect').classList.toggle('hidden', name !== 'viewTasks');
  $('settingsTitle').classList.toggle('hidden', name !== 'viewSettings');
  $('btnSettings').classList.toggle('on', name === 'viewSettings');
  $('btnCompleted').classList.toggle('hidden', name !== 'viewTasks');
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
  body.title = isOpen ? '클릭하여 접기 · 더블클릭하여 제목 수정' : '클릭하여 전체 보기 · 더블클릭하여 제목 수정';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = t.title || '(제목 없음)';
  title.ondblclick = (e) => {
    e.stopPropagation();
    clearTimeout(clickTimer);
    startEdit(t, title);
  };
  body.appendChild(title);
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

  if (t.notes) {
    const n = document.createElement('div');
    n.className = 'notes';
    n.textContent = t.notes;
    body.appendChild(n);
  }
  const di = t.status !== 'completed' && dueInfo(t.due);
  if (di) {
    const d = document.createElement('span');
    d.className = 'due ' + di.cls;
    d.textContent = '📅 ' + di.label;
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
}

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

function startEdit(t, titleEl) {
  if (t._tmp) return;
  const input = document.createElement('input');
  input.className = 'title-edit';
  input.value = t.title || '';
  titleEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v && v !== t.title) {
      t.title = v;
      render();
      const listId = state.listId;
      await mutate(() => call(window.gt.update(listId, t.id, { title: v })));
    } else render();
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
}

async function removeTask(t) {
  if (t._tmp) return;
  if (!confirm(`"${t.title}" 할 일을 삭제할까요?`)) return;
  state.tasks = state.tasks.filter((x) => x.id !== t.id && x.parent !== t.id);
  render();
  const listId = state.listId;
  await mutate(() => call(window.gt.remove(listId, t.id)));
}

$('addForm').onsubmit = async (e) => {
  e.preventDefault();
  const title = $('addTitle').value.trim();
  if (!title || !state.listId) return;
  const task = { title };
  if ($('addDue').value) task.due = $('addDue').value + 'T00:00:00.000Z';
  $('addTitle').value = '';
  $('addDue').value = '';
  // 저장을 기다리지 않고 바로 화면에 보여 줌 (Google처럼 맨 위에)
  const tmp = { ...task, id: 'tmp-' + Date.now(), status: 'needsAction', position: '', _tmp: true };
  const listId = state.listId;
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
};
$('addDue').onkeydown = (e) => {
  if (e.key === 'Enter') $('addForm').requestSubmit();
};

$('listSelect').onchange = async (e) => {
  state.listId = e.target.value;
  window.gt.setSetting('listId', state.listId);
  state.tasks = cachedTasks(state.listId) || []; // 저장해 둔 것 먼저 보여 주고 새로 받기
  render();
  await loadTasks().catch(() => {});
};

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
// ---------- settings ----------
async function renderSettings() {
  const r = await window.gt.prefs();
  if (!r.ok) return;
  const p = r.data;
  $('optMeal').checked = p.mealOn;
  $('optCalendar').checked = p.calOn;
  $('optRoster').checked = p.rosterOn;
  $('optTimetable').checked = p.ttOn;
  $('optPin').checked = p.alwaysOnTop;
  $('optAutoStart').checked = p.autoStart;
  $('optOpacity').value = Math.round(p.opacity * 100);
  $('opacityVal').textContent = Math.round(p.opacity * 100) + '%';
  for (const b of $('themeSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.theme === p.theme);
  $('appVersion').textContent = 'v' + p.version;
  const f = await window.gt.fonts();
  if (f.ok) {
    $('optFont').replaceChildren(
      ...f.data.list.map(({ key, label }) => {
        const o = document.createElement('option');
        o.value = key;
        o.textContent = label;
        return o;
      })
    );
    $('optFont').value = f.data.current;
  }
  loadMsg();
  const u = await window.gt.updateStatus();
  if (u.ok) renderUpdate(u.data);
}

function openSettings() {
  if (currentView === 'viewSettings') return;
  viewBeforeSettings = currentView;
  showView('viewSettings');
  renderSettings();
}
function closeSettings() {
  if (currentView !== 'viewSettings') return;
  currentView = null;
  showView(viewBeforeSettings || 'viewTasks');
  if (viewBeforeSettings === 'viewTasks') refreshAll(true);
}

$('btnSettings').onclick = () => (currentView === 'viewSettings' ? closeSettings() : openSettings());
$('btnCloseSettings').onclick = closeSettings;
$('optMeal').onchange = (e) => window.gt.setWidget('meal', e.target.checked);
$('optCalendar').onchange = (e) => window.gt.setWidget('calendar', e.target.checked);
$('optRoster').onchange = (e) => window.gt.setWidget('roster', e.target.checked);
$('optTimetable').onchange = (e) => window.gt.setWidget('timetable', e.target.checked);
$('btnAddTimetable').onclick = (e) => {
  e.preventDefault();
  window.gt.setWidget('timetable-add');
};
$('optPin').onchange = (e) => window.gt.setPinned(e.target.checked);
$('optAutoStart').onchange = (e) => window.gt.setAutoStart(e.target.checked);
$('optOpacity').oninput = (e) => {
  $('opacityVal').textContent = e.target.value + '%';
  window.gt.setOpacity(Number(e.target.value) / 100);
};
$('optFont').onchange = (e) => window.gt.setFont(e.target.value);

// ---------- 📨 메신저 쪽지 ----------
const MSG_FIELDS = { name: 'msgName', homeroom: 'msgHomeroom', subject: 'msgSubject', duties: 'msgDuties', classes: 'msgClasses', ttTeacher: 'msgTtTeacher', timetable: 'msgTimetable' };
function fmtTime(iso) {
  return iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}
function renderMsg(s) {
  if (!s) return;
  $('optMsg').checked = s.enabled;
  $('msgBox').classList.toggle('hidden', !s.enabled);
  for (const b of $('msgToolSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.tool === s.tool);
  for (const [k, id] of Object.entries(MSG_FIELDS)) if (document.activeElement !== $(id)) $(id).value = s.profile?.[k] || '';
  // AI 설치 여부
  const names = { claude: 'Claude Code', codex: 'Codex' };
  const has = s.cli?.[s.tool];
  const other = s.tool === 'claude' ? 'codex' : 'claude';
  let cliMsg;
  if (has) cliMsg = `✅ ${names[s.tool]}가 설치되어 있어요` + (s.cli.custom?.[s.tool] ? ' (직접 고른 파일)' : '');
  else if (s.tool === 'codex') cliMsg = s.cli?.chatgpt
    ? '❌ ChatGPT 앱만 있고 Codex가 없어요. ChatGPT 앱과 Codex 앱은 달라요 — Microsoft Store에서 「Codex」 앱을 설치하고 로그인하세요.'
    : '❌ Codex가 이 PC에 없어요. Microsoft Store에서 「Codex」 앱(OpenAI)을 설치하고 로그인하세요.';
  else cliMsg = s.cli?.claudeDesktop
    ? '❌ Claude 앱만 있고 Claude Code가 없어요. Claude 앱과 별도로 「Claude Code」를 설치하고 로그인해야 해요.'
    : '❌ Claude Code가 이 PC에 없어요. 「Claude Code」를 설치하고 로그인하세요.';
  if (!has && s.cli?.[other]) cliMsg += ` (${names[other]}는 설치되어 있어요)`;
  const loggedIn = s.cli?.[s.tool + 'Login'];
  if (has && !loggedIn) cliMsg = `⚠ ${names[s.tool]}는 설치되어 있지만 로그인이 필요해요. 「🔑 로그인하기」를 누르면 창이 열려요 — 브라우저에서 로그인한 뒤 창을 닫으세요.`;
  const installing = s.cli?.installing === s.tool;
  if (installing) cliMsg = `⏳ ${names[s.tool]}를 설치하는 중이에요 (1~3분)…`;
  $('msgCliMsg').textContent = cliMsg;
  $('btnMsgInstall').classList.toggle('hidden', !!has);
  $('btnMsgInstall').disabled = installing;
  $('btnMsgInstall').textContent = installing ? '⏳ 설치 중…'
    : s.tool === 'codex' ? '⬇ Microsoft Store에서 Codex 설치' : '⬇ Claude Code 바로 설치';
  $('btnMsgLogin').classList.toggle('hidden', !has || !!loggedIn);
  $('btnMsgPickCli').classList.toggle('hidden', !!has && !s.cli.custom?.[s.tool]);
  $('btnMsgPickCli').textContent = `${s.tool === 'codex' ? 'codex.exe' : 'claude.exe'} 직접 찾기…`;
  $('btnMsgClearCli').classList.toggle('hidden', !s.cli?.custom?.[s.tool]);
  $('optMsgAuto').checked = s.aiAuto;
  $('btnMsgRunAI').disabled = !has || s.aiRunning;
  $('btnMsgRunAI').textContent = s.aiRunning ? '⏳ 분류 중…' : '▶ 지금 분류하기';

  const lines = [];
  lines.push(s.running ? `🟢 수집 중 · 이번 달 ${s.count}건` : `⚪ 수집기 꺼짐 · 이번 달 ${s.count}건`);
  if (s.aiRunning) lines.push(`🤖 ${names[s.tool]}로 분류하는 중…`);
  else if (s.aiLast?.at) lines.push(s.aiLast.ok
    ? `🤖 마지막 분류 ${fmtTime(s.aiLast.at)} ✅`
    : `🤖 분류 실패 (${fmtTime(s.aiLast.at)}): ${s.aiLast.error}`);
  if (!s.loggedIn) lines.push('⚠ Google 로그인 후에 할 일로 보낼 수 있어요');
  const l = s.last;
  if (l?.error) lines.push(`⚠ 보내기 실패 (${fmtTime(l.at)}): ${l.error}`);
  else if (l?.at) lines.push(`마지막 보내기 ${fmtTime(l.at)} · 새로 ${l.added} · 수정 ${l.updated + (l.moved || 0)} · 제외 ${l.excluded}`);
  $('msgStatus').textContent = lines.join('\n');
  $('msgStatus').style.whiteSpace = 'pre-line';
}
// 컴시간 알리미 교사 목록 (처음 한 번만 채움). 없으면 고르기 칸을 숨김
let ttTeachersLoaded = false;
async function loadTtTeachers() {
  if (ttTeachersLoaded) return;
  const r = await window.gt.msgTeachers();
  ttTeachersLoaded = true;
  if (!r.ok || !r.data?.length) {
    $('msgTtTeacher').classList.add('hidden');
    return;
  }
  const sel = $('msgTtTeacher');
  for (const t of [...r.data].sort((a, b) => a.name.localeCompare(b.name, 'ko'))) {
    const o = document.createElement('option');
    o.value = String(t.id);
    o.textContent = `📅 ${t.name} 선생님 시간표 (컴시간, 매주 자동)`;
    sel.append(o);
  }
}
function renderTtLock(s) {
  // 교사를 골랐으면 시간표 칸은 자동(읽기 전용) — 고르기를 해제하면 직접 입력
  const auto = !!s?.profile?.ttTeacher;
  $('msgTimetable').readOnly = auto;
  $('msgTimetable').title = auto ? '컴시간 시간표가 매주 자동으로 들어가요. 직접 쓰려면 위에서 "교사 고르기"를 해제하세요.' : '';
}
async function loadMsg(force = false) {
  await loadTtTeachers();
  const r = await window.gt.msgState(force);
  if (r.ok) {
    renderMsg(r.data);
    renderTtLock(r.data);
  }
}
// 교사를 고르면 그 선생님의 이번 주 시간표를 칸에 채움
$('msgTtTeacher').addEventListener('change', async (e) => {
  const id = e.target.value;
  if (id) {
    const r = await window.gt.msgTtText(id);
    if (r.ok) $('msgTimetable').value = r.data;
    else setStatus('⚠ ' + r.error, true);
  }
  const profile = {};
  for (const [k, fid] of Object.entries(MSG_FIELDS)) profile[k] = $(fid).value.trim();
  const r = await window.gt.msgSet({ profile });
  if (r.ok) {
    renderMsg(r.data);
    renderTtLock(r.data);
  }
});
$('optMsg').onchange = async (e) => {
  const r = await window.gt.msgSet({ enabled: e.target.checked });
  if (r.ok) renderMsg(r.data);
};
for (const id of Object.values(MSG_FIELDS).filter((x) => x !== 'msgTtTeacher')) {
  $(id).onchange = async () => {
    const profile = {};
    for (const [k, fid] of Object.entries(MSG_FIELDS)) profile[k] = $(fid).value.trim();
    const r = await window.gt.msgSet({ profile });
    if (r.ok) renderMsg(r.data);
  };
}
$('msgToolSeg').onclick = async (e) => {
  const tool = e.target.closest('button')?.dataset.tool;
  if (!tool) return;
  const r = await window.gt.msgSet({ tool });
  if (r.ok) renderMsg(r.data);
};
const curTool = () => $('msgToolSeg').querySelector('button.on')?.dataset.tool || 'claude';
$('btnMsgInstall').onclick = async () => {
  const tool = curTool();
  if (tool === 'claude') {
    $('btnMsgInstall').disabled = true;
    $('btnMsgInstall').textContent = '⏳ 설치 중…';
  }
  const r = await window.gt.msgOpenInstall(tool);
  if (!r.ok) setStatus('⚠ ' + r.error, true);
  else if (r.data?.opened === 'store') setStatus('Store에서 「설치」를 누르세요. 설치가 끝나면 이 화면으로 돌아오면 확인돼요.', true);
  else if (r.data?.opened === 'web') setStatus('설치 안내 페이지를 열었어요. 설치 후 이 화면으로 돌아오세요.', true);
  else if (r.data?.installed) setStatus('✅ Claude Code를 설치했어요. 이제 「🔑 로그인하기」를 눌러 주세요.', true);
  loadMsg();
};
$('btnMsgLogin').onclick = async () => {
  const r = await window.gt.msgOpenLogin(curTool());
  setStatus(r.ok ? '로그인 창을 열었어요. 브라우저에서 로그인한 뒤 창을 닫고 이 화면으로 돌아오세요.' : '⚠ ' + r.error, true);
};
// 설치·로그인 하고 돌아오면 바로 다시 확인
window.addEventListener('focus', () => {
  if (currentView === 'viewSettings' && $('optMsg').checked) loadMsg(true);
});
$('btnMsgPickCli').onclick = async () => {
  const r = await window.gt.msgPickCli();
  if (r.ok) { renderMsg(r.data); if (r.data.cli?.custom?.[r.data.tool]) setStatus('✅ 실행 확인 완료 — 이 파일로 분류할게요'); }
  else setStatus('⚠ ' + r.error, true);
};
$('btnMsgClearCli').onclick = async () => {
  const r = await window.gt.msgPickCli(true);
  if (r.ok) renderMsg(r.data);
};
$('btnMsgPrompt').onclick = async () => {
  // 입력 중인 내 정보도 먼저 저장
  const profile = {};
  for (const [k, fid] of Object.entries(MSG_FIELDS)) profile[k] = $(fid).value.trim();
  await window.gt.msgSet({ profile });
  const r = await window.gt.msgCopyPrompt();
  const tool = $('msgToolSeg').querySelector('button.on')?.textContent || 'AI';
  setStatus(r.ok ? `프롬프트를 복사했어요. ${tool}에 붙여넣으세요.` : '⚠ ' + r.error);
};
$('btnMsgFolder').onclick = () => window.gt.msgOpenFolder();
$('optMsgAuto').onchange = async (e) => {
  const r = await window.gt.msgSet({ aiAuto: e.target.checked });
  if (r.ok) renderMsg(r.data);
};
$('btnMsgRunAI').onclick = async () => {
  const profile = {};
  for (const [k, fid] of Object.entries(MSG_FIELDS)) profile[k] = $(fid).value.trim();
  await window.gt.msgSet({ profile });
  $('btnMsgRunAI').disabled = true;
  $('btnMsgRunAI').textContent = '⏳ 분류 중…';
  const r = await window.gt.msgRunAI();
  if (r.ok) renderMsg(r.data);
  else setStatus('⚠ ' + r.error);
};
$('btnMsgSync').onclick = async () => {
  $('btnMsgSync').disabled = true;
  const r = await window.gt.msgSync();
  $('btnMsgSync').disabled = false;
  if (r.ok) renderMsg(r.data);
};
window.gt.onMsgChanged(() => currentView === 'viewSettings' && loadMsg());
$('themeSeg').onclick = (e) => {
  const t = e.target.closest('button')?.dataset.theme;
  if (t) window.gt.setTheme(t);
};
// 업데이트 확인
let updState = { state: 'idle' };
function renderUpdate(s) {
  updState = s || { state: 'idle' };
  const v = $('appVersion').textContent || '';
  const btn = $('btnCheckUpdate');
  const at = updState.checkedAt
    ? ' · ' + new Date(updState.checkedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + ' 확인'
    : '';
  const text = {
    dev: '개발용 실행 중 (설치 버전에서만 업데이트)',
    idle: `현재 ${v}`,
    checking: '확인 중… (최대 45초)',
    latest: `✅ 최신 버전입니다 (${v})${at}`,
    downloading: `새 버전 v${updState.version || ''} 받는 중… ${updState.percent || 0}%`,
    ready: `새 버전 v${updState.version} 준비 완료`,
    error: `⚠ 확인 실패 — ${updState.message || '인터넷 연결을 확인해 주세요'}`,
  }[updState.state] || '';
  $('updStatus').textContent = text;
  $('updStatus').title = updState.state === 'error' ? updState.message || '' : '';
  btn.textContent = updState.state === 'ready' ? '지금 업데이트' : updState.state === 'error' ? '다시 시도' : '업데이트 확인';
  btn.disabled = ['dev', 'checking', 'downloading'].includes(updState.state);
  btn.classList.toggle('hidden', updState.state === 'dev');
  if (updState.state === 'ready') showUpdate(updState.version);
}
$('btnCheckUpdate').onclick = async () => {
  if (updState.state === 'ready') return window.gt.installUpdate();
  renderUpdate({ state: 'checking' });
  const r = await window.gt.checkUpdate();
  // 실패해도 버튼이 "확인 중"에 멈추지 않게 항상 결과 표시
  renderUpdate(r.ok ? r.data : { state: 'error', message: r.error });
};
window.gt.onUpdateStatus(renderUpdate);

window.gt.onPrefsChanged(() => currentView === 'viewSettings' && renderSettings());
window.gt.onOpenSettings(openSettings);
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
