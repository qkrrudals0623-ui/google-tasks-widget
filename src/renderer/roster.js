// 명렬표 창. 학생 명단은 이 PC의 %APPDATA%\Google Tasks Widget\roster.json 에만 저장된다.
// 보기 전용. 명단 추가·수정·삭제는 ⚙ 설정(위젯별 > 명렬표)에서 한다.
const $ = (id) => document.getElementById(id);

const state = {
  title: '',
  students: [], // [{ no: '3801', name: '홍길동' }]
};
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
window.roster.onChanged(() => init()); // 설정에서 명단을 고쳤을 때

// ---------- boot ----------
async function init() {
  const r = await window.roster.load();
  if (r.ok) {
    const d = r.data;
    state.title = d.title || '';
    state.students = (Array.isArray(d.students) ? d.students : []).map((s) => ({ no: s.no || '', name: s.name || '' }));
    renderPin(d.alwaysOnTop);
  } else setStatus('⚠ ' + r.error);
  $('viewList').classList.remove('hidden');
  renderList();
}

init();
