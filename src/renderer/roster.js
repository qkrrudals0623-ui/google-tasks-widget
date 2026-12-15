// 명렬표 창. 학생 명단은 이 PC의 %APPDATA%\Google Tasks Widget\roster.json 에만 저장된다.
const $ = (id) => document.getElementById(id);

const state = {
  title: '',
  students: [], // [{ no: '10101', name: '홍길동', checked: false }]
  checkDate: '', // 체크한 날짜 (날짜가 바뀌면 체크를 자동으로 지움)
};

// ---------- helpers ----------
const pad = (n) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let statusTimer;
function setStatus(msg) {
  $('statusMsg').textContent = msg || '';
  clearTimeout(statusTimer);
  if (msg) statusTimer = setTimeout(() => ($('statusMsg').textContent = ''), 3000);
}

function showView(name) {
  for (const v of ['viewList', 'viewEdit']) $(v).classList.toggle('hidden', v !== name);
  $('btnEdit').classList.toggle('on', name === 'viewEdit');
}

const byNo = (a, b) =>
  a.no && b.no ? a.no.localeCompare(b.no, 'ko', { numeric: true }) : a.no ? -1 : b.no ? 1 : 0;

async function save() {
  const r = await window.roster.save({ title: state.title, students: state.students, checkDate: state.checkDate });
  if (!r.ok) setStatus('⚠ 저장 실패: ' + r.error);
}

// ---------- 붙여넣기 해석 ----------
// 엑셀/나이스에서 복사한 줄(탭 구분), 쉼표 구분, 또는 "10101 홍길동" 처럼 띄어쓰기 구분을 모두 받는다.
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
    const words = cells.filter((c) => !/^\d+$/.test(c) && !SKIP_WORDS.has(c));
    if (!words.length) continue; // 이름이 없는 줄(머리글 등)은 건너뜀
    if (!nums.length && /학번|성명|이름/.test(line)) continue; // 머리글 줄
    const no = nums.sort((a, b) => b.length - a.length)[0] || ''; // 가장 긴 숫자 = 학번
    out.push({ no, name: words[0] });
  }
  return out;
}

// ---------- 목록 ----------
function renderTitle() {
  $('rosterTitle').textContent = '📋 ' + (state.title || '명렬표');
}

function renderCount() {
  const n = state.students.length;
  const c = state.students.filter((s) => s.checked).length;
  $('checkCount').textContent = n ? `전체 ${n}명 · ✓ ${c}명` : '';
  $('btnClearChecks').classList.toggle('hidden', !c);
}

function renderList() {
  renderTitle();
  const list = $('studentList');
  list.replaceChildren(
    ...state.students.map((s) => {
      const li = el('li', 'student' + (s.checked ? ' checked' : ''));
      li.append(el('span', 'box', '✓'), el('span', 'no', s.no), el('span', 'name', s.name));
      const del = el('button', 'del', '✕');
      del.title = '이 학생 지우기';
      del.onclick = (e) => {
        e.stopPropagation();
        if (!confirm(`${s.name} 학생을 명단에서 지울까요?`)) return;
        state.students = state.students.filter((x) => x !== s);
        save();
        renderList();
      };
      li.append(del);
      li.onclick = () => {
        s.checked = !s.checked;
        state.checkDate = today();
        li.classList.toggle('checked', s.checked);
        renderCount();
        save();
      };
      return li;
    })
  );
  $('emptyMsg').classList.toggle('hidden', state.students.length > 0);
  renderCount();
}

$('btnClearChecks').onclick = () => {
  for (const s of state.students) s.checked = false;
  save();
  renderList();
};

$('addForm').onsubmit = (e) => {
  e.preventDefault();
  const no = $('addNo').value.trim();
  const name = $('addName').value.trim();
  if (!name) {
    $('addName').focus();
    return;
  }
  state.students.push({ no, name, checked: false });
  state.students.sort(byNo);
  save();
  renderList();
  $('addNo').value = '';
  $('addName').value = '';
  $('addNo').focus();
  setStatus(`${name} 추가됨`);
};
// 학번 칸에서 Enter → 이름 칸으로
$('addNo').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    $('addName').focus();
  }
});

// ---------- 편집 (붙여넣기) ----------
function openEdit() {
  $('titleInput').value = state.title;
  $('pasteBox').value = state.students.map((s) => (s.no ? `${s.no}\t${s.name}` : s.name)).join('\n');
  updateParseMsg();
  showView('viewEdit');
  $('pasteBox').focus();
}

function updateParseMsg() {
  const n = parseLines($('pasteBox').value).length;
  $('parseMsg').textContent = n ? `${n}명 인식됨` : '';
}
$('pasteBox').addEventListener('input', updateParseMsg);

$('btnSaveEdit').onclick = () => {
  const parsed = parseLines($('pasteBox').value);
  // 이미 체크된 학생은 체크를 유지
  const checked = new Set(state.students.filter((s) => s.checked).map((s) => s.no + '|' + s.name));
  state.students = parsed.map((p) => ({ ...p, checked: checked.has(p.no + '|' + p.name) }));
  state.title = $('titleInput').value.trim();
  save();
  showView('viewList');
  renderList();
  setStatus(`${parsed.length}명 저장됨`);
};

$('btnCancelEdit').onclick = () => showView('viewList');
$('btnEdit').onclick = () => ($('viewEdit').classList.contains('hidden') ? openEdit() : showView('viewList'));
$('rosterTitle').onclick = () => {
  openEdit();
  $('titleInput').focus();
  $('titleInput').select();
};
$('btnHide').onclick = () => window.roster.hide();

// ---------- 📌 고정 ----------
let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.roster.setPinned(!pinned);
window.roster.onPinChanged(renderPin);

// ---------- 날짜가 바뀌면 출석 체크 초기화 ----------
function resetChecksIfNewDay() {
  if (!state.checkDate || state.checkDate === today()) return false;
  for (const s of state.students) s.checked = false;
  state.checkDate = '';
  save();
  return true;
}
setInterval(() => resetChecksIfNewDay() && renderList(), 60 * 1000);

// ---------- boot ----------
async function init() {
  const r = await window.roster.load();
  if (r.ok) {
    const d = r.data;
    state.title = d.title || '';
    state.students = Array.isArray(d.students) ? d.students : [];
    state.checkDate = d.checkDate || '';
    renderPin(d.alwaysOnTop);
  } else setStatus('⚠ ' + r.error);
  resetChecksIfNewDay();
  showView('viewList');
  renderList();
}

init();
