// 처음 설치 안내: ① 학교 → ② Google 로그인 → ③ 쓸 위젯. (설정 > 고급 > 처음 설치 안내에서 다시 볼 수 있음)
const $ = (id) => document.getElementById(id) || (console.warn('missing element #' + id), document.createElement('div'));

let step = 1;
let state = null; // main.js setupState()
let widgetsTouched = false; // 3단계 체크를 사용자가 직접 바꿨는지 (바꿨으면 학교 선택으로 다시 덮어쓰지 않음)

async function refresh() {
  const r = await window.gt.setupState();
  if (r.ok) state = r.data;
  render();
}

function render() {
  for (let i = 1; i <= 3; i++) {
    $('su' + i).classList.toggle('hidden', i !== step);
    $('suDot' + i).classList.toggle('on', i <= step);
  }
  const s = state;
  if (!s) return;
  $('suSchoolNow').textContent = s.school ? '✅ ' + s.school.name : '';
  $('suLoginNow').textContent = !s.hasCredentials
    ? '⚠ credentials.json 파일이 없어요 (README 참고) — 할 일은 나중에 설정해도 돼요'
    : s.loggedIn ? '✅ 로그인되어 있어요' : '아직 로그인하지 않았어요';
  $('suLogin').classList.toggle('hidden', !s.hasCredentials || s.loggedIn);
  $('suBack').classList.toggle('hidden', step === 1);
  $('suNext').textContent =
    step === 3 ? '끝내기' : step === 1 ? (s.school ? '다음' : '건너뛰기') : s.loggedIn || !s.hasCredentials ? '다음' : '건너뛰기';
}

function enterStep(n) {
  step = n;
  $('suMsg').textContent = '';
  if (n === 3 && !widgetsTouched) {
    // 이미 켜 둔 위젯은 그대로 체크, 처음이면 시간표 + (학교를 골랐으면) 급식·캘린더
    const w = state.widgets;
    const any = w.meal || w.calendar || w.roster || w.timetable;
    $('suTimetable').checked = any ? w.timetable : true;
    $('suMeal').checked = any ? w.meal : !!state.school;
    $('suCalendar').checked = any ? w.calendar : !!state.school;
    $('suRoster').checked = any ? w.roster : false;
  }
  render();
}

$('suBack').onclick = () => enterStep(step - 1);
$('suNext').onclick = async () => {
  if (step < 3) return enterStep(step + 1);
  $('suNext').disabled = true;
  $('suMsg').textContent = '설정하는 중…';
  const r = await window.gt.setupFinish({
    timetable: $('suTimetable').checked,
    meal: $('suMeal').checked,
    calendar: $('suCalendar').checked,
    roster: $('suRoster').checked,
  });
  if (!r.ok) {
    $('suNext').disabled = false;
    $('suMsg').textContent = '⚠ ' + r.error;
  }
};
for (const id of ['suTimetable', 'suMeal', 'suCalendar', 'suRoster']) $(id).onchange = () => (widgetsTouched = true);

// 학교 찾기 (설정 > 급식과 같은 방식)
$('suSchoolForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('suSchoolInput').value.trim();
  if (!name) return;
  $('suSchoolMsg').textContent = '검색 중…';
  $('suSchoolList').replaceChildren();
  const r = await window.meal.searchSchool(name);
  if (!r.ok) {
    $('suSchoolMsg').textContent = '⚠ ' + r.error;
    return;
  }
  $('suSchoolMsg').textContent = r.data.length ? '학교를 눌러 선택하세요' : '검색 결과가 없어요';
  $('suSchoolList').replaceChildren(
    ...r.data.map((sc) => {
      const li = document.createElement('li');
      li.textContent = sc.name;
      const small = document.createElement('small');
      small.textContent = [sc.office, sc.address].filter(Boolean).join(' · ');
      li.append(small);
      li.onclick = async () => {
        const rr = await window.cal.setSchool(sc);
        if (!rr.ok) {
          $('suSchoolMsg').textContent = '⚠ ' + rr.error;
          return;
        }
        $('suSchoolList').replaceChildren();
        $('suSchoolMsg').textContent = '';
        $('suSchoolInput').value = '';
        await refresh();
      };
      return li;
    })
  );
};

// Google 로그인
$('suLogin').onclick = async () => {
  $('suLogin').disabled = true;
  $('suMsg').textContent = '브라우저에서 로그인을 진행해 주세요…';
  const r = await window.gt.login();
  $('suLogin').disabled = false;
  $('suMsg').textContent = r.ok ? '' : '⚠ 로그인 실패: ' + r.error;
  await refresh();
};
window.gt.onAuthChanged(refresh);

refresh().then(() => enterStep(1));
