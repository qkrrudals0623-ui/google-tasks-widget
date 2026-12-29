// 설정 창: 위쪽 탭으로 위젯별 설정. 어떤 위젯의 ⚙를 눌러도 이 창이 열린다.
// 화면에 없는 요소를 찾으면 오류로 전체가 멈추지 않도록 빈 요소를 돌려줌 (콘솔에 경고)
const $ = (id) => document.getElementById(id) || (console.warn('missing element #' + id), document.createElement('div'));

// 탭 3개(기본 / 위젯별 / 고급). 위젯의 ⚙로 열면 「위젯별」 탭에서 그 위젯이 선택된 채로 열린다
const MAIN_TABS = ['basic', 'widgets', 'advanced'];
const WIDGETS = ['tasks', 'timetable', 'meal', 'calendar', 'roster', 'messenger'];
let currentTab = 'basic';
let currentWidget = 'tasks';
const msgVisible = () => currentTab === 'widgets' && currentWidget === 'messenger';

let statusTimer;
function setStatus(msg, sticky = false) {
  $('statusMsg').textContent = msg || '';
  clearTimeout(statusTimer);
  if (msg && !sticky) statusTimer = setTimeout(() => ($('statusMsg').textContent = ''), 5000);
}

// ---------- 탭 ----------
function showTab(tab) {
  if (tab === 'common') tab = 'basic'; // 예전 이름
  if (WIDGETS.includes(tab)) {
    currentWidget = tab; // 위젯 이름으로 열면 「위젯별」 탭에서 그 위젯을 보여 줌
    tab = 'widgets';
  } else if (!MAIN_TABS.includes(tab)) tab = 'basic';
  currentTab = tab;
  for (const b of $('tabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const t of MAIN_TABS) $('tab-' + t).classList.toggle('hidden', t !== tab);
  if (tab === 'widgets') showWidget(currentWidget);
  else document.querySelector('.pages').scrollTop = 0;
}
// 위젯별 탭에서 위젯 하나를 보여 주고 그 설정만 불러온다
function showWidget(w) {
  if (!WIDGETS.includes(w)) w = 'tasks';
  currentWidget = w;
  for (const b of $('wChips').querySelectorAll('button')) b.classList.toggle('on', b.dataset.w === w);
  for (const x of WIDGETS) $('wp-' + x).classList.toggle('hidden', x !== w);
  document.querySelector('.pages').scrollTop = 0;
  if (w === 'tasks') {
    renderTasksTab();
    loadTaskNotify();
  }
  if (w === 'meal') renderMealTab();
  if (w === 'calendar') renderCalTab();
  if (w === 'roster') loadRoster();
  if (w === 'timetable') {
    loadMyTt();
    loadBell();
  }
  if (w === 'messenger') loadMsg(true);
}
// 다른 위젯 설정으로 가기
function goWidget(w) {
  currentWidget = w;
  showTab('widgets');
}
$('tabs').onclick = (e) => {
  const t = e.target.closest('button')?.dataset.tab;
  if (t) showTab(t);
};
$('wChips').onclick = (e) => {
  const w = e.target.closest('button')?.dataset.w;
  if (w) showWidget(w);
};
window.gt.onSettingsTab(showTab);
$('btnGoMeal').onclick = () => goWidget('meal');

// ---------- 공통 + 위젯 켜기/끄기 ----------
async function renderPrefs() {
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
}
async function renderFonts() {
  const f = await window.gt.fonts();
  if (!f.ok) return;
  $('optFont').replaceChildren(
    ...f.data.list.map(({ key, label, css }) => {
      const o = document.createElement('option');
      o.value = key;
      o.textContent = label;
      o.style.fontFamily = css + ', sans-serif'; // 목록에서 각 글꼴로 미리보기
      o.dataset.css = css;
      return o;
    })
  );
  $('optFont').value = f.data.current;
  showFontSample();
}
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
function showFontSample() {
  const css = $('optFont').selectedOptions[0]?.dataset.css;
  $('fontSample').style.fontFamily = css ? css + ', sans-serif' : '';
}
$('optFont').onchange = (e) => {
  window.gt.setFont(e.target.value);
  showFontSample();
};
$('themeSeg').onclick = (e) => {
  const t = e.target.closest('button')?.dataset.theme;
  if (t) window.gt.setTheme(t);
};
window.gt.onPrefsChanged(renderPrefs);

// ---------- 위젯 자동 정렬 · 처음 설치 안내 ----------
$('btnArrange').onclick = async () => {
  const r = await window.gt.arrangeWidgets();
  $('arrangeMsg').textContent = !r.ok
    ? '⚠ ' + r.error
    : !r.data.count
      ? '켜 둔 위젯이 없어요'
      : r.data.overflow
        ? `위젯 ${r.data.count}개를 놓았어요. 화면에 다 안 들어가서 일부는 겹쳐요 — 창 크기를 줄여 보세요.`
        : `✅ 위젯 ${r.data.count}개를 나란히 놓았어요`;
};
$('btnShowSetup').onclick = () => window.gt.showSetup();

// ---------- 알림 시험 · 백업 ----------
$('btnTestNotice').onclick = async () => {
  const r = await window.gt.testNotice();
  setStatus(r.ok
    ? '알림을 보냈어요 — 화면 오른쪽 아래를 보세요. 안 보이면 Windows 설정 > 시스템 > 알림에서 「학교 위젯」을 켜 주세요.'
    : '⚠ ' + r.error, true);
};
$('btnBackupExport').onclick = async () => {
  const r = await window.gt.backupExport();
  if (!r.ok) $('backupMsg').textContent = '⚠ ' + r.error;
  else if (r.data) $('backupMsg').textContent = '✅ 저장했어요: ' + r.data;
};
$('btnBackupImport').onclick = async () => {
  const r = await window.gt.backupImport();
  if (!r.ok) $('backupMsg').textContent = '⚠ ' + r.error;
  else if (r.data) $('backupMsg').textContent = '✅ 불러왔어요. 위젯을 다시 시작해요…';
};

// 알림 "몇 분 전" 고르기 (0분 = 그 시각에)
function fillLeads(sel, leads, value, zeroText) {
  sel.replaceChildren(
    ...leads.map((m) => {
      const o = document.createElement('option');
      o.value = String(m);
      o.textContent = m === 0 ? zeroText : (m >= 60 && m % 60 === 0 ? m / 60 + '시간' : m + '분') + ' 전에';
      return o;
    })
  );
  sel.value = String(value);
}

// ---------- 할 일 마감 알림 ----------
function renderTaskNotify(n) {
  $('optTnMorning').checked = n.morning;
  $('optTnMorningAt').value = n.morningAt;
  $('optTnMorningAt').disabled = !n.morning;
  $('optTnBefore').checked = n.before;
  fillLeads($('optTnLead'), n.leads, n.lead, '마감 시각에');
  $('optTnLead').disabled = !n.before;
}
async function loadTaskNotify() {
  const r = await window.gt.taskNotifyGet();
  if (r.ok) renderTaskNotify(r.data);
}
async function saveTaskNotify() {
  const r = await window.gt.taskNotifySet({
    morning: $('optTnMorning').checked,
    morningAt: $('optTnMorningAt').value || '08:30',
    before: $('optTnBefore').checked,
    lead: Number($('optTnLead').value),
  });
  if (r.ok) {
    renderTaskNotify(r.data);
    setStatus('✅ 마감 알림 설정을 저장했어요');
  }
}
for (const id of ['optTnMorning', 'optTnMorningAt', 'optTnBefore', 'optTnLead']) $(id).onchange = saveTaskNotify;

// ---------- 할 일 ----------
async function renderTasksTab() {
  const r = await window.gt.status();
  if (!r.ok) return;
  const s = r.data;
  const local = s.taskSource === 'local';
  for (const b of $('taskSourceSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.src === (local ? 'local' : 'google'));
  $('taskAccount').textContent = local
    ? '이 PC에만 저장 중이에요 — 로그인이 필요 없어요'
    : !s.hasCredentials
      ? '⚠ credentials.json 파일이 없어요 (README 참고)'
      : s.loggedIn ? '✅ Google 계정에 연결되어 있어요' : '로그인이 필요해요';
  $('btnTaskLogin').classList.toggle('hidden', local || !s.hasCredentials || s.loggedIn);
}
$('taskSourceSeg').onclick = async (e) => {
  const src = e.target.closest('button')?.dataset.src;
  if (!src) return;
  await window.gt.setTaskSource(src);
  setStatus(src === 'local' ? '이 PC에만 저장하도록 바꿨어요' : 'Google Tasks로 바꿨어요 — 로그인이 필요하면 아래 버튼을 눌러 주세요');
  renderTasksTab();
};
$('btnTaskLogin').onclick = async () => {
  $('btnTaskLogin').disabled = true;
  setStatus('브라우저에서 로그인을 진행해 주세요…', true);
  const r = await window.gt.login();
  $('btnTaskLogin').disabled = false;
  setStatus(r.ok ? '' : '⚠ 로그인 실패: ' + r.error, !r.ok);
  renderTasksTab();
};
window.gt.onAuthChanged(renderTasksTab);

// ---------- 급식 (학교) ----------
async function renderMealTab() {
  const r = await window.meal.settings();
  const s = r.ok ? r.data.school : null;
  $('schoolName').textContent = s ? `현재 학교: ${s.name}` : '학교가 아직 선택되지 않았어요';
}
$('schoolForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('schoolInput').value.trim();
  if (!name) return;
  $('schoolMsg').textContent = '검색 중…';
  $('schoolList').replaceChildren();
  const r = await window.meal.searchSchool(name);
  if (!r.ok) {
    $('schoolMsg').textContent = '⚠ ' + r.error;
    return;
  }
  $('schoolMsg').textContent = r.data.length ? '학교를 눌러 선택하세요' : '검색 결과가 없어요';
  $('schoolList').replaceChildren(
    ...r.data.map((sc) => {
      const li = document.createElement('li');
      li.textContent = sc.name;
      const small = document.createElement('small');
      small.textContent = [sc.office, sc.address].filter(Boolean).join(' · ');
      li.append(small);
      li.onclick = async () => {
        const rr = await window.cal.setSchool(sc);
        if (rr.ok) {
          $('schoolList').replaceChildren();
          $('schoolMsg').textContent = '';
          $('schoolInput').value = '';
          setStatus(`✅ ${sc.name}로 바꿨어요`);
          renderMealTab();
        } else setStatus('⚠ ' + rr.error, true);
      };
      return li;
    })
  );
};
window.meal.onSettingsChanged(renderMealTab);

// ---------- 캘린더 ----------
async function renderCalTab() {
  const r = await window.cal.settings();
  if (!r.ok) return;
  const s = r.data;
  $('optNeis').checked = !!s.showNeis;
  for (const b of $('calViewSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.view === s.view);
  for (const b of $('calStyleSeg').querySelectorAll('button'))
    b.classList.toggle('on', b.dataset.style === (s.monthStyle === 'line' ? 'line' : 'text'));
  for (const b of $('calWeekSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.ws === (s.weekStart === 'sun' ? 'sun' : 'mon'));
  $('optDday').checked = s.dday !== false;
  $('optDdayAuto').checked = s.ddayAuto !== false;
  $('optDdayAuto').disabled = s.dday === false;
  renderGcalTab(s.gcal);
}
$('optDday').onchange = (e) => window.cal.setSetting('dday', e.target.checked);
$('optDdayAuto').onchange = (e) => window.cal.setSetting('ddayAuto', e.target.checked);

// ---------- 구글 캘린더 연동 ----------
function renderGcalTab(g) {
  if (!g) return;
  const fmt = (iso) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const bad = !!(g.last && !g.last.ok);
  let text;
  if (!g.enabled) text = '연결 안 됨';
  else if (g.busy) text = '⏳ 일정을 맞추는 중…';
  else if (!g.loggedIn) text = '⚠ Google 로그인이 필요해요 — 「다시 연결」을 눌러 주세요';
  else if (bad) text = `⚠ ${g.last.error} (${fmt(g.last.at)})`;
  else if (g.last?.at) {
    const s = g.last.stats || {};
    const parts = [];
    if (s.added || s.updated) parts.push(`가져옴 ${(s.added || 0) + (s.updated || 0)}`);
    if (s.pushed) parts.push(`보냄 ${s.pushed}`);
    if (s.removed) parts.push(`지움 ${s.removed}`);
    if (s.failed) parts.push(`못 맞춤 ${s.failed}`);
    text = `✅ 연결됨 · 마지막 동기화 ${fmt(g.last.at)}` + (parts.length ? ` (${parts.join(' · ')})` : '');
  } else text = '✅ 연결됨';
  $('gcalStatus').textContent = text;
  $('gcalStatus').title = text;
  $('btnGcalConnect').textContent = g.enabled ? '다시 연결' : '구글 캘린더 연결하기';
  $('btnGcalConnect').classList.toggle('hidden', g.enabled && g.loggedIn && !bad);
  $('btnGcalSync').classList.toggle('hidden', !g.enabled);
  $('btnGcalSync').disabled = !!g.busy;
  $('btnGcalOff').classList.toggle('hidden', !g.enabled);
}
$('btnGcalConnect').onclick = async () => {
  $('btnGcalConnect').disabled = true;
  setStatus('브라우저에서 구글 로그인을 해 주세요 — 「캘린더」 항목에 꼭 체크!', true);
  const r = await window.cal.gcalConnect();
  $('btnGcalConnect').disabled = false;
  if (r.ok) {
    setStatus('✅ 연결했어요. 일정을 맞추는 중이에요…');
    renderGcalTab(r.data);
  } else setStatus('⚠ ' + r.error, true);
};
$('btnGcalSync').onclick = async () => {
  const r = await window.cal.gcalSync();
  if (r.ok) renderGcalTab(r.data);
};
$('btnGcalOff').onclick = async () => {
  if (!confirm('구글 캘린더 연결을 끊을까요?\n구글에서 가져온 일정은 위젯에서만 사라지고, 구글 캘린더에는 그대로 남아요.')) return;
  const r = await window.cal.gcalDisconnect();
  if (r.ok) {
    renderGcalTab(r.data);
    setStatus('연결을 끊었어요');
  }
};
window.cal.onGcalChanged(renderGcalTab);
$('optNeis').onchange = (e) => window.cal.setSetting('showNeis', e.target.checked);
$('calViewSeg').onclick = async (e) => {
  const v = e.target.closest('button')?.dataset.view;
  if (!v) return;
  await window.cal.setSetting('view', v);
  renderCalTab();
};
$('calWeekSeg').onclick = async (e) => {
  const v = e.target.closest('button')?.dataset.ws;
  if (!v) return;
  await window.cal.setSetting('weekStart', v);
  renderCalTab();
};
$('calStyleSeg').onclick = async (e) => {
  const v = e.target.closest('button')?.dataset.style;
  if (!v) return;
  await window.cal.setSetting('monthStyle', v);
  renderCalTab();
};
window.cal.onSettingsChanged(renderCalTab);

// ---------- 내 시간표 (컴시간 알리미 없이 직접 입력) ----------
const MY_DAYS = ['월', '화', '수', '목', '금'];
let myPeriods = 7;
$('myPeriods').replaceChildren(
  ...Array.from({ length: 10 }, (_, i) => {
    const o = document.createElement('option');
    o.value = String(i + 1);
    o.textContent = i + 1 + '교시까지';
    return o;
  })
);
function readMyGrid() {
  const cells = [];
  for (let p = 0; p < myPeriods; p++) {
    cells.push(MY_DAYS.map((_, d) => $('my-' + p + '-' + d)?.value || ''));
  }
  return cells;
}
function renderMyGrid(cells) {
  const head = document.createElement('tr');
  head.append(document.createElement('th'));
  for (const d of MY_DAYS) {
    const th = document.createElement('th');
    th.textContent = d;
    head.append(th);
  }
  const rows = [head];
  for (let p = 0; p < myPeriods; p++) {
    const tr = document.createElement('tr');
    const no = document.createElement('td');
    no.className = 'p';
    no.textContent = p + 1;
    tr.append(no);
    for (let d = 0; d < 5; d++) {
      const td = document.createElement('td');
      const inp = document.createElement('input');
      inp.id = 'my-' + p + '-' + d;
      inp.type = 'text';
      inp.maxLength = 30;
      inp.placeholder = '과목 학급';
      inp.value = cells[p]?.[d] || '';
      inp.onkeydown = (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        $('my-' + (p + 1) + '-' + d)?.focus(); // Enter → 아래 칸
      };
      td.append(inp);
      tr.append(td);
    }
    rows.push(tr);
  }
  $('myGrid').replaceChildren(...rows);
}
async function loadMyTt() {
  const r = await window.gt.myTtGet();
  if (!r.ok) return;
  myPeriods = r.data.periods;
  $('myPeriods').value = String(myPeriods);
  renderMyGrid(r.data.cells);
}
$('myPeriods').onchange = () => {
  const cells = readMyGrid();
  myPeriods = Number($('myPeriods').value);
  renderMyGrid(cells);
};
$('myTtSave').onclick = async () => {
  const r = await window.gt.myTtSet({ periods: myPeriods, cells: readMyGrid() });
  $('myTtMsg').textContent = r.ok ? '✅ 저장했어요' : '⚠ ' + r.error;
  setTimeout(() => ($('myTtMsg').textContent = ''), 4000);
  if (r.ok) {
    // 쪽지 AI 정보도 갱신 (내 시간표를 고른 상태면 시간표 글도 새로)
    if ($('msgTtTeacher').value === 'my') {
      const t = await window.gt.msgTtText('my');
      if (t.ok) $('msgTimetable').value = t.data;
      await window.gt.msgSet({ profile: readProfile() });
    }
    loadMsg();
  }
};
$('myTtClear').onclick = () => {
  if (!confirm('입력한 시간표를 모두 지울까요?')) return;
  renderMyGrid([]);
};

// ---------- 수업 시간 (교시별 시작 시각, 요일마다 다르게) · 수업 알림 ----------
// 저장 형식은 src/bell.js 참고. 칸에는 "9:00", "0900", "1:20"(오후)처럼 써도 저장할 때 09:00 / 13:20으로 맞춤
let bellData = null; // { periods, days[5][10], len[5], notify, lead, source, teachers, myEmpty, leads }
let bellPeriods = 7;
const pad2 = (n) => String(n).padStart(2, '0');
function normTime(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, '');
  if (!s) return '';
  const m = s.match(/^(\d{1,2})[:.시](\d{1,2})?분?$/) || s.match(/^(\d{1,2})(\d{2})$/) || s.match(/^(\d{1,2})$/);
  if (!m) return '';
  let h = Number(m[1]);
  const mi = Number(m[2] || 0);
  if (h >= 1 && h < 7) h += 12; // 학교 시간: 1:20 → 13:20
  if (h > 23 || mi > 59) return '';
  return pad2(h) + ':' + pad2(mi);
}
const toMin = (t) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const fromMin = (n) => pad2(Math.floor(n / 60) % 24) + ':' + pad2(n % 60);
let bellMsgTimer;
function bellSay(msg) {
  $('bellMsg').textContent = msg || '';
  clearTimeout(bellMsgTimer);
  if (msg) bellMsgTimer = setTimeout(() => ($('bellMsg').textContent = ''), 5000);
}
for (const [sel, from] of [[$('bellPeriods'), 1], [$('bfLunchAfter'), 0]]) {
  sel.replaceChildren(
    ...Array.from({ length: 11 - from }, (_, i) => {
      const n = i + from;
      const o = document.createElement('option');
      o.value = String(n);
      o.textContent = sel.id === 'bellPeriods' ? n + '교시까지' : n ? n + '교시' : '없음';
      return o;
    })
  );
}
$('bfLunchAfter').value = '4';

// 칸 값 → { periods, days, len } (보이지 않는 교시의 값도 그대로 둠)
function readBellGrid() {
  const days = (bellData?.days || Array.from({ length: 5 }, () => Array(10).fill(''))).map((row) => row.slice());
  for (let d = 0; d < 5; d++) {
    for (let p = 0; p < bellPeriods; p++) {
      const inp = document.getElementById('bell-' + p + '-' + d);
      if (inp) days[d][p] = normTime(inp.value);
    }
  }
  const len = [0, 1, 2, 3, 4].map((d) => {
    const v = Math.round(Number(document.getElementById('bell-len-' + d)?.value));
    return v >= 10 && v <= 180 ? v : 45;
  });
  return { periods: bellPeriods, days, len };
}
// 시각이 잘못됐거나 앞 교시보다 이르면 빨간 칸
function checkBellGrid() {
  let bad = 0;
  for (let d = 0; d < 5; d++) {
    let prev = -1;
    for (let p = 0; p < bellPeriods; p++) {
      const inp = document.getElementById('bell-' + p + '-' + d);
      if (!inp) continue;
      const raw = inp.value.trim();
      const t = normTime(raw);
      const wrong = (raw && !t) || (t && toMin(t) <= prev);
      inp.classList.toggle('bad', !!wrong);
      if (wrong) bad++;
      if (t) prev = toMin(t);
    }
  }
  return bad;
}
function renderBellGrid(days, len) {
  const head = document.createElement('tr');
  head.append(document.createElement('th'));
  for (const d of MY_DAYS) {
    const th = document.createElement('th');
    th.textContent = d;
    head.append(th);
  }
  const rows = [head];
  for (let p = 0; p < bellPeriods; p++) {
    const tr = document.createElement('tr');
    const no = document.createElement('td');
    no.className = 'p';
    no.textContent = p + 1;
    tr.append(no);
    for (let d = 0; d < 5; d++) {
      const td = document.createElement('td');
      const inp = document.createElement('input');
      inp.id = 'bell-' + p + '-' + d;
      inp.type = 'text';
      inp.maxLength = 8;
      inp.placeholder = '--:--';
      inp.value = days?.[d]?.[p] || '';
      inp.onchange = () => {
        const t = normTime(inp.value);
        if (t) inp.value = t;
        checkBellGrid();
      };
      inp.onkeydown = (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        document.getElementById('bell-' + (p + 1) + '-' + d)?.focus(); // Enter → 아래 칸
      };
      td.append(inp);
      tr.append(td);
    }
    rows.push(tr);
  }
  const tr = document.createElement('tr');
  tr.className = 'len';
  const lab = document.createElement('td');
  lab.className = 'p';
  lab.textContent = '분';
  lab.title = '수업 시간(분)';
  tr.append(lab);
  for (let d = 0; d < 5; d++) {
    const td = document.createElement('td');
    const inp = document.createElement('input');
    inp.id = 'bell-len-' + d;
    inp.type = 'number';
    inp.min = '10';
    inp.max = '180';
    inp.title = MY_DAYS[d] + '요일 수업 시간(분)';
    inp.value = String(len?.[d] || 45);
    td.append(inp);
    tr.append(td);
  }
  rows.push(tr);
  $('bellGrid').replaceChildren(...rows);
  checkBellGrid();
}
function renderBellOptions(b) {
  $('optBellNotify').checked = b.notify;
  fillLeads($('optBellLead'), b.leads, b.lead, '정각에');
  $('optBellLead').disabled = !b.notify;
  const src = $('optBellSource');
  const opts = [['', '자동 (시간표 창에서 고른 교사 → 내 시간표)'], ['my', '✏ 내 시간표 (직접 입력)' + (b.myEmpty ? ' — 아직 비어 있음' : '')]];
  for (const t of [...(b.teachers || [])].sort((a, c) => a.name.localeCompare(c.name, 'ko'))) {
    opts.push(['teacher:' + t.id, `📅 ${t.name} 선생님 (컴시간 알리미)`]);
  }
  src.replaceChildren(
    ...opts.map(([v, text]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = text;
      return o;
    })
  );
  src.value = b.source || '';
  src.disabled = !b.notify;
}
async function loadBell() {
  const r = await window.gt.bellGet();
  if (!r.ok) return;
  bellData = r.data;
  bellPeriods = bellData.periods;
  $('bellPeriods').value = String(bellPeriods);
  renderBellGrid(bellData.days, bellData.len);
  renderBellOptions(bellData);
}
$('bellPeriods').onchange = () => {
  const cur = readBellGrid();
  bellData = { ...bellData, ...cur };
  bellPeriods = Number($('bellPeriods').value);
  renderBellGrid(cur.days, cur.len);
};
$('bfApply').onclick = () => {
  const first = normTime($('bfFirst').value);
  if (!first) return bellSay('⚠ 1교시 시작 시각을 확인해 주세요 (예: 9:00)');
  const num = (id, lo, hi, def) => {
    const v = Math.round(Number($(id).value));
    return v >= lo && v <= hi ? v : def;
  };
  const len = num('bfLen', 10, 120, 45);
  const rest = num('bfRest', 0, 60, 10);
  const lunch = num('bfLunch', 0, 120, 50);
  const after = Number($('bfLunchAfter').value);
  const cur = readBellGrid();
  const times = [];
  for (let p = 0, t = toMin(first); p < bellPeriods; p++) {
    times.push(fromMin(t));
    t += len + (p + 1 === after ? lunch : rest);
  }
  const which = $('bfDay').value === 'all' ? [0, 1, 2, 3, 4] : [Number($('bfDay').value)];
  for (const d of which) {
    for (let p = 0; p < bellPeriods; p++) cur.days[d][p] = times[p];
    cur.len[d] = len;
  }
  bellData = { ...bellData, ...cur };
  renderBellGrid(cur.days, cur.len);
  bellSay('채웠어요. 확인하고 「저장」을 눌러 주세요.');
};
$('bellCopyMon').onclick = () => {
  const cur = readBellGrid();
  for (let d = 1; d < 5; d++) {
    cur.days[d] = cur.days[0].slice();
    cur.len[d] = cur.len[0];
  }
  bellData = { ...bellData, ...cur };
  renderBellGrid(cur.days, cur.len);
  bellSay('월요일 시각을 복사했어요. 「저장」을 눌러 주세요.');
};
$('bellClear').onclick = () => {
  if (!confirm('입력한 수업 시각을 모두 지울까요?')) return;
  const empty = Array.from({ length: 5 }, () => Array(10).fill(''));
  bellData = { ...bellData, days: empty };
  renderBellGrid(empty, readBellGrid().len);
};
$('bellSave').onclick = async () => {
  if (checkBellGrid()) return bellSay('⚠ 빨간 칸을 확인해 주세요 (시각이 잘못됐거나 앞 교시보다 일러요)');
  const r = await window.gt.bellSet(readBellGrid());
  if (!r.ok) return bellSay('⚠ ' + r.error);
  bellData = { ...bellData, ...r.data };
  renderBellGrid(bellData.days, bellData.len);
  bellSay('✅ 저장했어요');
};
async function saveBellOptions() {
  const r = await window.gt.bellSet({
    notify: $('optBellNotify').checked,
    lead: Number($('optBellLead').value),
    source: $('optBellSource').value,
  });
  if (!r.ok) return setStatus('⚠ ' + r.error, true);
  bellData = { ...bellData, ...r.data };
  renderBellOptions(bellData);
  setStatus('✅ 수업 알림 설정을 저장했어요');
}
for (const id of ['optBellNotify', 'optBellLead', 'optBellSource']) $(id).onchange = saveBellOptions;

// ---------- 명렬표 (명단 고치기) ----------
let rDraft = []; // [{ no, name }]
let rTitle = '';
const SKIP_WORDS = new Set(['남', '여', '남자', '여자', '학번', '번호', '이름', '성명', '성별', '반', '번']);
function parseLines(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = (line.includes('\t') ? line.split('\t') : line.includes(',') ? line.split(',') : line.split(/\s+/))
      .map((c) => c.trim())
      .filter(Boolean);
    const nums = cells.filter((c) => /^\d+$/.test(c));
    const words = cells.filter((c) => !/^\d+$/.test(c) && !SKIP_WORDS.has(c) && !/^사용법/.test(c));
    if (!words.length) continue; // 이름이 없는 줄(머리글 등)은 건너뜀
    if (!nums.length && /학번|성명|이름/.test(line)) continue;
    const no = nums.sort((a, b) => b.length - a.length)[0] || ''; // 가장 긴 숫자 = 학번
    out.push({ no, name: words[0] });
  }
  return out;
}
const byNo = (a, b) =>
  a.no && b.no ? a.no.localeCompare(b.no, 'ko', { numeric: true }) : a.no ? -1 : b.no ? 1 : 0;
let rMsgTimer;
function rSay(msg) {
  $('rMsg').textContent = msg || '';
  clearTimeout(rMsgTimer);
  if (msg) rMsgTimer = setTimeout(() => ($('rMsg').textContent = ''), 4000);
}
function renderRows(focusLast = false) {
  const list = $('rRows');
  list.replaceChildren(
    ...rDraft.map((st, i) => {
      const li = document.createElement('li');
      li.className = 'r-row';
      const no = document.createElement('input');
      no.className = 'no-in';
      no.value = st.no;
      no.placeholder = '학번';
      no.oninput = () => (st.no = no.value.trim());
      const name = document.createElement('input');
      name.className = 'name-in';
      name.value = st.name;
      name.placeholder = '이름';
      name.oninput = () => (st.name = name.value.trim());
      // 학번 Enter → 이름, 이름 Enter → 다음 줄(마지막이면 새 줄)
      no.onkeydown = (e) => e.key === 'Enter' && !e.isComposing && (e.preventDefault(), name.focus());
      name.onkeydown = (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        const next = list.children[i + 1]?.querySelector('.no-in');
        if (next) next.focus();
        else addRow();
      };
      const del = document.createElement('button');
      del.className = 'r-del';
      del.type = 'button';
      del.textContent = '✕';
      del.title = '이 학생 지우기';
      del.onclick = () => {
        rDraft.splice(i, 1);
        renderRows();
      };
      li.append(no, name, del);
      return li;
    })
  );
  $('rCount').textContent = '(' + rDraft.filter((st) => st.name).length + '명)';
  if (focusLast) list.lastElementChild?.querySelector('.no-in')?.focus();
}
function addRow() {
  rDraft.push({ no: '', name: '' });
  renderRows(true);
  $('rRows').lastElementChild?.scrollIntoView({ block: 'nearest' });
}
async function loadRoster() {
  const r = await window.roster.load();
  if (!r.ok) return rSay('⚠ ' + r.error);
  const d = r.data;
  rTitle = d.title || '';
  rDraft = (Array.isArray(d.students) ? d.students : []).map((st) => ({ no: st.no || '', name: st.name || '' }));
  $('rTitle').value = rTitle;
  $('rPasteBox').value = '';
  $('rPasteReplace').checked = false;
  $('rPasteDetails').open = rDraft.length === 0; // 처음이면 붙여넣기 칸을 펼쳐 둠
  updateParseMsg();
  renderRows();
}
function updateParseMsg() {
  const n = parseLines($('rPasteBox').value).length;
  $('rParseMsg').textContent = n ? n + '명 인식됨' : '';
}
$('rPasteBox').addEventListener('input', updateParseMsg);
$('rAddRow').onclick = addRow;
$('rReload').onclick = loadRoster;
$('rApplyPaste').onclick = () => {
  const parsed = parseLines($('rPasteBox').value);
  if (!parsed.length) return rSay('붙여넣은 내용에서 학생을 찾지 못했어요');
  if ($('rPasteReplace').checked) rDraft = [];
  // 같은 학번이 이미 있으면 이름만 바꾸고, 없으면 추가
  for (const p of parsed) {
    const same = p.no && rDraft.find((d) => d.no === p.no);
    if (same) same.name = p.name;
    else rDraft.push(p);
  }
  rDraft = rDraft.filter((d) => d.no || d.name).sort(byNo);
  $('rPasteBox').value = '';
  updateParseMsg();
  renderRows();
  rSay(parsed.length + '명을 넣었어요. 저장을 눌러 주세요.');
};
$('rTemplate').onclick = async () => {
  const r = await window.roster.saveTemplate();
  if (!r.ok) rSay('⚠ ' + r.error);
  else if (r.data) rSay('엑셀 양식을 저장했어요');
};
$('rSave').onclick = async () => {
  const students = rDraft.filter((st) => st.name).map((st) => ({ no: st.no, name: st.name })).sort(byNo);
  const r = await window.roster.save({ title: $('rTitle').value.trim(), students, checkDate: '' });
  if (!r.ok) return rSay('⚠ 저장 실패: ' + r.error);
  rDraft = students;
  renderRows();
  rSay(students.length + '명 저장됨');
};

// ---------- 📨 메신저 쪽지 ----------
const MSG_FIELDS = { name: 'msgName', homeroom: 'msgHomeroom', subject: 'msgSubject', duties: 'msgDuties', classes: 'msgClasses', ttTeacher: 'msgTtTeacher', timetable: 'msgTimetable' };
function fmtTime(iso) {
  return iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}
function readProfile() {
  const profile = {};
  for (const [k, fid] of Object.entries(MSG_FIELDS)) profile[k] = $(fid).value.trim();
  return profile;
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
  $('optMsgClean').checked = s.autoClean !== false;
  $('msgCleanInfo').textContent = s.cleanLast?.at
    ? `마지막 정리 ${fmtTime(s.cleanLast.at)} · ${s.cleanLast.removed}건 정리 (${(s.cleanLast.freed / 1024).toFixed(0)}KB 확보)`
    : '';
  $('btnMsgRunAI').disabled = !has || s.aiRunning;
  $('btnMsgRunAI').textContent = s.aiRunning ? '⏳ 분류 중…' : '▶ 지금 분류하기';

  const lines = [];
  lines.push(s.running ? `🟢 수집 중 · 이번 달 ${s.count}건` : `⚪ 수집기 꺼짐 · 이번 달 ${s.count}건`);
  if (s.aiRunning) lines.push(`🤖 ${names[s.tool]}로 분류하는 중…`);
  else if (s.aiLast?.at) lines.push(s.aiLast.ok
    ? `🤖 마지막 분류 ${fmtTime(s.aiLast.at)} ✅`
    : `🤖 분류 실패 (${fmtTime(s.aiLast.at)}): ${s.aiLast.error}`);
  if (!s.loggedIn) lines.push('⚠ Google 로그인(또는 「이 PC에만 저장」 선택) 후에 할 일로 보낼 수 있어요');
  const l = s.last;
  if (l?.error) lines.push(`⚠ 보내기 실패 (${fmtTime(l.at)}): ${l.error}`);
  else if (l?.at) lines.push(`마지막 보내기 ${fmtTime(l.at)} · 새로 ${l.added} · 수정 ${l.updated + (l.moved || 0)} · 제외 ${l.excluded}`);
  $('msgStatus').textContent = lines.join('\n');
}
// 컴시간 알리미 교사 목록 (처음 한 번만 채움). 없으면 고르기 칸을 숨김
let ttTeachersLoaded = false;
async function loadTtTeachers() {
  if (ttTeachersLoaded) return;
  const r = await window.gt.msgTeachers();
  ttTeachersLoaded = true;
  const sel = $('msgTtTeacher');
  const mine = document.createElement('option');
  mine.value = 'my';
  mine.textContent = '✏ 내 시간표 (위젯별 > 시간표에서 직접 입력한 것)';
  sel.append(mine);
  for (const t of [...(r.ok ? r.data : [])].sort((a, b) => a.name.localeCompare(b.name, 'ko'))) {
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
  const r = await window.gt.msgSet({ profile: readProfile() });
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
    const r = await window.gt.msgSet({ profile: readProfile() });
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
  if (msgVisible() && $('optMsg').checked) loadMsg(true);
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
  await window.gt.msgSet({ profile: readProfile() }); // 입력 중인 내 정보도 먼저 저장
  const r = await window.gt.msgCopyPrompt();
  const tool = $('msgToolSeg').querySelector('button.on')?.textContent || 'AI';
  setStatus(r.ok ? `프롬프트를 복사했어요. ${tool}에 붙여넣으세요.` : '⚠ ' + r.error);
};
$('btnMsgFolder').onclick = () => window.gt.msgOpenFolder();
$('optMsgClean').onchange = async (e) => {
  const r = await window.gt.msgSet({ autoClean: e.target.checked });
  if (r.ok) renderMsg(r.data);
};
$('btnMsgClean').onclick = async () => {
  $('btnMsgClean').disabled = true;
  const r = await window.gt.msgClean();
  $('btnMsgClean').disabled = false;
  if (!r.ok) return setStatus('⚠ ' + r.error, true);
  renderMsg(r.data.state);
  setStatus(r.data.removed ? `🧹 ${r.data.removed}건을 정리했어요 (${(r.data.freed / 1024).toFixed(0)}KB)` : '정리할 쪽지가 없어요 (분류가 끝난 한 달 지난 쪽지만 정리해요)');
};
$('optMsgAuto').onchange = async (e) => {
  const r = await window.gt.msgSet({ aiAuto: e.target.checked });
  if (r.ok) renderMsg(r.data);
};
$('btnMsgRunAI').onclick = async () => {
  await window.gt.msgSet({ profile: readProfile() });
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
window.gt.onMsgChanged(() => msgVisible() && loadMsg());

// ---------- 업데이트 ----------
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
}
$('btnWhatsNew').onclick = () => window.gt.showWhatsNew();
$('btnCheckUpdate').onclick = async () => {
  if (updState.state === 'ready') return window.gt.installUpdate();
  renderUpdate({ state: 'checking' });
  const r = await window.gt.checkUpdate();
  // 실패해도 버튼이 "확인 중"에 멈추지 않게 항상 결과 표시
  renderUpdate(r.ok ? r.data : { state: 'error', message: r.error });
};
window.gt.onUpdateStatus(renderUpdate);

// ---------- 시작 ----------
(async () => {
  showTab(new URLSearchParams(location.search).get('tab') || 'basic');
  await Promise.all([renderPrefs(), renderFonts()]);
  const u = await window.gt.updateStatus();
  if (u.ok) renderUpdate(u.data);
})();
