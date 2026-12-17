const $ = (id) => document.getElementById(id);
const REFRESH_MS = 30 * 60 * 1000;
const ALLERGY = {
  1: '난류', 2: '우유', 3: '메밀', 4: '땅콩', 5: '대두', 6: '밀', 7: '고등어', 8: '게', 9: '새우',
  10: '돼지고기', 11: '복숭아', 12: '토마토', 13: '아황산류', 14: '호두', 15: '닭고기', 16: '쇠고기',
  17: '오징어', 18: '조개류(굴, 전복, 홍합 포함)', 19: '잣',
};

const state = {
  settings: null,
  date: startOfDay(new Date()), // 보고 있는 날짜
  followToday: true, // 날짜가 바뀌면 자동으로 오늘로 이동
  days: new Map(), // 'YYYYMMDD' -> { fetchedAt, meals: [meal] }
  tab: null, // 선택한 식사 종류 (조식/중식/석식)
  details: false,
};

// ---------- helpers ----------
function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const isToday = (d) => ymd(d) === ymd(new Date());

let statusTimer;
function setStatus(msg, sticky = false) {
  $('statusMsg').textContent = msg || '';
  clearTimeout(statusTimer);
  if (msg && !sticky) statusTimer = setTimeout(() => ($('statusMsg').textContent = ''), 4000);
}

function showView(name) {
  for (const v of ['viewSchool', 'viewMeal']) $(v).classList.toggle('hidden', v !== name);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ---------- data ----------
async function loadDay(d, force = false) {
  const key = ymd(d);
  const cached = state.days.get(key);
  if (cached && !force && Date.now() - cached.fetchedAt < REFRESH_MS) return cached.meals;
  const r = await window.meal.meals(key);
  if (!r.ok) throw new Error(r.error);
  state.days.set(key, { fetchedAt: Date.now(), meals: r.data });
  return r.data;
}

// 앞뒤 평일을 미리 받아 두기 (◀ ▶ 누를 때 바로 보이도록)
function prefetchAround(d) {
  for (const delta of [-1, 1]) {
    const x = new Date(d);
    do x.setDate(x.getDate() + delta);
    while (x.getDay() === 0 || x.getDay() === 6);
    loadDay(x).catch(() => {});
  }
}

// 지금 시각에 맞는 식사 (아침 9시 전 조식, 오후 2시 전 중식, 그 후 석식)
function defaultTab(meals) {
  const types = meals.map((m) => m.type);
  if (!isToday(state.date)) return types.includes('중식') ? '중식' : types[0];
  const h = new Date().getHours();
  const want = h < 9 ? '조식' : h < 14 ? '중식' : '석식';
  if (types.includes(want)) return want;
  return types.includes('중식') ? '중식' : types[0];
}

// ---------- rendering ----------
function renderDate() {
  const d = state.date;
  const wd = '일월화수목금토'[d.getDay()];
  const label = `${d.getMonth() + 1}월 ${d.getDate()}일 (${wd})`;
  $('dateLabel').textContent = isToday(d) ? `오늘 · ${label}` : label;
  $('dateLabel').classList.toggle('today', isToday(d));
  $('dateLabel').classList.toggle('weekend', d.getDay() === 0 || d.getDay() === 6);
}

function renderMeals(meals) {
  renderDate();
  const tabs = $('mealTabs');
  const body = $('mealBody');

  if (!meals.length) {
    tabs.replaceChildren();
    const wk = state.date.getDay() === 0 || state.date.getDay() === 6;
    body.replaceChildren(el('div', 'muted center', wk ? '주말에는 급식이 없어요 🛋️' : '급식 정보가 없습니다'));
    return;
  }

  if (!meals.some((m) => m.type === state.tab)) state.tab = defaultTab(meals);
  tabs.replaceChildren(
    ...(meals.length > 1
      ? meals.map((m) => {
          const b = el('button', 'tab' + (m.type === state.tab ? ' on' : ''), m.type);
          b.onclick = () => {
            state.tab = m.type;
            renderMeals(meals);
          };
          return b;
        })
      : [el('span', 'tab single', meals[0].type)])
  );

  const meal = meals.find((m) => m.type === state.tab);
  const showAllergy = state.settings.showAllergy;
  const list = el('ul', 'dishes');
  for (const d of meal.dishes) {
    const li = el('li', 'dish');
    li.append(el('span', 'dish-name', d.name));
    if (showAllergy && d.allergy.length) {
      const a = el('span', 'allergy', d.allergy.join('.'));
      a.title = d.allergy.map((n) => `${n}. ${ALLERGY[n] || '?'}`).join('\n');
      li.append(a);
    }
    list.append(li);
  }

  const info = el('div', 'info');
  if (meal.calories) info.append(el('span', 'kcal', '🔥 ' + meal.calories.replace(/\s*Kcal/i, ' kcal')));
  const more = el('button', 'link', state.details ? '접기 ▲' : '영양·원산지 ▼');
  more.onclick = () => {
    state.details = !state.details;
    renderMeals(meals);
  };
  info.append(more);

  const parts = [list, info];
  if (state.details) {
    const box = el('div', 'details');
    if (meal.nutrition.length) {
      box.append(el('div', 'details-head', '영양 정보'));
      box.append(el('div', 'details-body', meal.nutrition.join('\n')));
    }
    if (meal.origin.length) {
      box.append(el('div', 'details-head', '원산지'));
      box.append(el('div', 'details-body', meal.origin.join('\n')));
    }
    if (showAllergy) {
      box.append(el('div', 'details-head', '알레르기 번호'));
      box.append(el('div', 'details-body', Object.entries(ALLERGY).map(([n, v]) => `${n}.${v}`).join('  ')));
    }
    parts.push(box);
  }
  body.replaceChildren(...parts);
}

async function show(force = false) {
  renderDate();
  const date = state.date;
  const cached = state.days.has(ymd(date));
  if (!cached) $('mealBody').replaceChildren(el('div', 'muted center', '불러오는 중…'));
  if (force || !cached) $('mealTabs').replaceChildren();
  try {
    const meals = await loadDay(date, force);
    if (date === state.date) renderMeals(meals);
    if (force || !cached)
      setStatus('업데이트됨 ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }));
    prefetchAround(date);
  } catch (e) {
    if (date !== state.date) return;
    $('mealBody').replaceChildren();
    setStatus('⚠ ' + e.message, true);
  }
}

function moveDay(delta) {
  const d = new Date(state.date);
  d.setDate(d.getDate() + delta);
  // 주말 건너뛰기
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + delta);
  state.date = d;
  state.followToday = isToday(d);
  state.tab = null;
  show();
}

function goToday() {
  state.date = startOfDay(new Date());
  state.followToday = true;
  state.tab = null;
  show();
}

// ---------- school ----------
function renderSchoolName() {
  const s = state.settings.school;
  $('schoolName').textContent = s ? `🍱 ${s.name}` : '🍱 급식';
}

function openSchoolPicker() {
  showView('viewSchool');
  $('btnCancelSchool').classList.toggle('hidden', !state.settings.school);
  $('schoolList').replaceChildren();
  $('searchMsg').textContent = '';
  $('searchInput').value = '';
  $('searchInput').focus();
}

$('searchForm').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('searchInput').value.trim();
  if (!q) return;
  $('searchMsg').textContent = '검색 중…';
  const r = await window.meal.searchSchool(q);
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
        state.settings.school = s;
        await window.meal.setSetting('school', s);
        state.days.clear();
        renderSchoolName();
        showView('viewMeal');
        goToday();
      };
      return li;
    })
  );
};

$('btnCancelSchool').onclick = () => showView('viewMeal');
$('schoolName').onclick = openSchoolPicker;
window.meal.onChangeSchool(openSchoolPicker);

// ---------- toolbar ----------
$('btnPrev').onclick = () => moveDay(-1);
$('btnNext').onclick = () => moveDay(1);
$('dateLabel').onclick = goToday;
$('btnRefresh').onclick = () => state.settings.school && show(true);
$('btnHide').onclick = () => window.meal.hide();

function renderAllergyBtn() {
  $('btnAllergy').classList.toggle('on', !!state.settings.showAllergy);
}
$('btnAllergy').onclick = () => {
  state.settings.showAllergy = !state.settings.showAllergy;
  window.meal.setSetting('showAllergy', state.settings.showAllergy);
  renderAllergyBtn();
  if (state.settings.school) show();
};
window.meal.onSettingsChanged((s) => {
  const schoolChanged = state.settings?.school?.schoolCode !== s.school?.schoolCode;
  state.settings = s;
  renderAllergyBtn();
  if (schoolChanged) {
    // 학사일정 창에서 학교를 바꾼 경우
    state.days.clear();
    renderSchoolName();
    if (s.school) showView('viewMeal');
  }
  if (s.school) show();
});

let pinned = false;
function renderPin(on) {
  pinned = !!on;
  $('btnPin').classList.toggle('on', pinned);
  $('btnPin').title = pinned ? '고정 해제' : '항상 위에 고정';
}
$('btnPin').onclick = () => window.meal.setPinned(!pinned);
$('btnSettings').onclick = () => window.gt.openSettings('meal');
window.meal.onPinChanged(renderPin);
window.meal.onRefresh(() => state.settings.school && show(true));

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || $('viewMeal').classList.contains('hidden')) return;
  if (e.key === 'ArrowLeft') moveDay(-1);
  if (e.key === 'ArrowRight') moveDay(1);
});

// ---------- boot ----------
async function init() {
  const r = await window.meal.settings();
  state.settings = r.data;
  renderPin(state.settings.alwaysOnTop);
  renderAllergyBtn();
  renderSchoolName();
  if (!state.settings.school) {
    openSchoolPicker();
    return;
  }
  showView('viewMeal');
  show();
}

// 자정이 지나면 오늘 날짜로, 식사 시간이 바뀌면 탭 자동 전환
let lastDay = ymd(new Date());
let lastTab = null;
setInterval(() => {
  if (!state.settings?.school || $('viewMeal').classList.contains('hidden')) return;
  const now = ymd(new Date());
  if (now !== lastDay) {
    lastDay = now;
    if (state.followToday) goToday();
    return;
  }
  const h = new Date().getHours();
  const slot = h < 9 ? 0 : h < 14 ? 1 : 2;
  if (lastTab !== null && slot !== lastTab && isToday(state.date)) {
    state.tab = null;
    show();
  }
  lastTab = slot;
}, 60 * 1000);
setInterval(() => state.settings?.school && show(true), REFRESH_MS);

window.addEventListener('focus', () => {
  if (state.settings?.school && !$('viewMeal').classList.contains('hidden')) show();
});

init();
