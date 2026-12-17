// 명렬표 창. 학생 명단은 이 PC의 %APPDATA%\Google Tasks Widget\roster.json 에만 저장된다.
// 보기 화면은 학번·이름만. 추가·수정·삭제는 ✎(편집)에서만.
const $ = (id) => document.getElementById(id);

const state = {
  title: '',
  students: [], // [{ no: '3801', name: '홍길동' }]
};
let draft = []; // 편집 중인 명단 [{ no, name }]

// ---------- helpers ----------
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
  const r = await window.roster.save({ title: state.title, students: state.students, checkDate: '' });
  if (!r.ok) setStatus('⚠ 저장 실패: ' + r.error);
}

// ---------- 붙여넣기 해석 ----------
// 엑셀/나이스에서 복사한 줄(탭 구분), 쉼표 구분, 또는 "3801 홍길동" 처럼 띄어쓰기 구분을 모두 받는다.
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
    if (!nums.length && /학번|성명|이름/.test(line)) continue; // 머리글 줄
    const no = nums.sort((a, b) => b.length - a.length)[0] || ''; // 가장 긴 숫자 = 학번
    out.push({ no, name: words[0] });
  }
  return out;
}

// ---------- 보기 ----------
function renderTitle() {
  $('rosterTitle').textContent = '📋 ' + (state.title || '명렬표');
}

function renderList() {
  renderTitle();
  $('studentList').replaceChildren(
    ...state.students.map((s) => {
      const li = el('li', 'student');
      li.append(el('span', 'no', s.no), el('span', 'name', s.name));
      return li;
    })
  );
  const n = state.students.length;
  $('countMsg').textContent = n ? `전체 ${n}명` : '';
  $('emptyMsg').classList.toggle('hidden', n > 0);
}

// ---------- 편집 (✎) ----------
function renderEdit(focusLast = false) {
  const list = $('editList');
  list.replaceChildren(
    ...draft.map((s, i) => {
      const li = el('li', 'edit-row');
      const no = el('input', 'no-in');
      no.value = s.no;
      no.placeholder = '학번';
      no.oninput = () => (s.no = no.value.trim());
      const name = el('input', 'name-in');
      name.value = s.name;
      name.placeholder = '이름';
      name.oninput = () => (s.name = name.value.trim());
      // 학번 Enter → 이름, 이름 Enter → 다음 줄(마지막이면 새 줄)
      no.onkeydown = (e) => e.key === 'Enter' && !e.isComposing && (e.preventDefault(), name.focus());
      name.onkeydown = (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        const next = list.children[i + 1]?.querySelector('.no-in');
        if (next) next.focus();
        else addRow();
      };
      const del = el('button', 'del', '✕');
      del.type = 'button';
      del.title = '이 학생 지우기';
      del.onclick = () => {
        draft.splice(i, 1);
        renderEdit();
      };
      li.append(no, name, del);
      return li;
    })
  );
  $('editCount').textContent = `(${draft.filter((s) => s.name).length}명)`;
  if (focusLast) list.lastElementChild?.querySelector('.no-in')?.focus();
}

function addRow() {
  draft.push({ no: '', name: '' });
  renderEdit(true);
  $('editList').lastElementChild?.scrollIntoView({ block: 'nearest' });
}

function openEdit() {
  draft = state.students.map((s) => ({ no: s.no, name: s.name }));
  $('titleInput').value = state.title;
  $('pasteBox').value = '';
  $('pasteReplace').checked = false;
  $('pasteDetails').open = state.students.length === 0; // 처음이면 붙여넣기 칸을 펼쳐 둠
  updateParseMsg();
  renderEdit();
  showView('viewEdit');
}

function updateParseMsg() {
  const n = parseLines($('pasteBox').value).length;
  $('parseMsg').textContent = n ? `${n}명 인식됨` : '';
}
$('pasteBox').addEventListener('input', updateParseMsg);

$('btnApplyPaste').onclick = () => {
  const parsed = parseLines($('pasteBox').value);
  if (!parsed.length) {
    setStatus('붙여넣은 내용에서 학생을 찾지 못했어요');
    return;
  }
  if ($('pasteReplace').checked) draft = [];
  // 같은 학번이 이미 있으면 이름만 바꾸고, 없으면 추가
  for (const p of parsed) {
    const same = p.no && draft.find((d) => d.no === p.no);
    if (same) same.name = p.name;
    else draft.push(p);
  }
  draft = draft.filter((d) => d.no || d.name).sort(byNo);
  $('pasteBox').value = '';
  updateParseMsg();
  renderEdit();
  setStatus(`${parsed.length}명을 넣었어요. 저장을 눌러 주세요.`);
};

$('btnTemplate').onclick = async () => {
  const r = await window.roster.saveTemplate();
  if (!r.ok) setStatus('⚠ ' + r.error);
  else if (r.data) setStatus('엑셀 양식을 저장했어요');
};

$('btnAddRow').onclick = addRow;

$('btnSaveEdit').onclick = () => {
  state.students = draft.filter((s) => s.name).map((s) => ({ no: s.no, name: s.name })).sort(byNo);
  state.title = $('titleInput').value.trim();
  save();
  showView('viewList');
  renderList();
  setStatus(`${state.students.length}명 저장됨`);
};

$('btnCancelEdit').onclick = () => showView('viewList');
$('btnEdit').onclick = () => ($('viewEdit').classList.contains('hidden') ? openEdit() : showView('viewList'));
$('btnHide').onclick = () => window.roster.hide();

// ---------- 📌 고정 ----------
let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.roster.setPinned(!pinned);
$('btnSettings').onclick = () => window.gt.openSettings('roster');
window.roster.onPinChanged(renderPin);

// ---------- boot ----------
async function init() {
  const r = await window.roster.load();
  if (r.ok) {
    const d = r.data;
    state.title = d.title || '';
    state.students = (Array.isArray(d.students) ? d.students : []).map((s) => ({ no: s.no || '', name: s.name || '' }));
    renderPin(d.alwaysOnTop);
  } else setStatus('⚠ ' + r.error);
  showView('viewList');
  renderList();
}

init();
