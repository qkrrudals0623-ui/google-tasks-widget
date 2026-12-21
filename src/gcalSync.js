// 내 일정(userData\calendar-events.json) ↔ Google 캘린더(기본 캘린더) 양방향 동기화.
// Electron 없이도 시험할 수 있게 API(api)를 넘겨받는 순수 함수로 만든다.
// 규칙
//  - 위젯에서 만든 일정 → Google에 추가 / Google에만 있는 일정 → 위젯에 추가(origin: 'google')
//  - 한쪽만 바뀌면 그쪽을 따르고, 양쪽 다 바뀌었으면 나중에 고친 쪽이 이김
//  - 위젯에서 지운 일정 → Google에서도 지움 / Google에서 지운 일정(동기화 기간 안) → 위젯에서도 지움
//  - 동기화 기간: 오늘 기준 31일 전 ~ 190일 뒤 (그 밖의 일정은 건드리지 않음)
//  - 짝이 없는 위젯 일정과 제목·날짜·시간이 똑같은 Google 일정은 새로 만들지 않고 짝지음 (처음 연결할 때 중복 방지)
// 내 일정에 더해지는 칸: time{start,end}|null(시간 지정 일정), googleId, gUpdated(Google 마지막 수정 시각),
//   gSnap(마지막으로 맞춘 내용), gColor(Google 색 번호), gSkip(Google이 거절한 내용), recurring(반복 일정의 하루), origin
const COLOR_TO_G = { blue: null, green: '2', red: '4', orange: '6', yellow: '5', teal: '7', purple: '3', gray: '8' };
const COLOR_FROM_G = { 1: 'purple', 2: 'green', 3: 'purple', 4: 'red', 5: 'yellow', 6: 'orange', 7: 'teal', 8: 'gray', 9: 'blue', 10: 'green', 11: 'red' };
const PAST_DAYS = 31;
const FUTURE_DAYS = 190;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function localDate(day, time = '00:00') {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h || 0, mi || 0);
}
const addDay = (day, n) => {
  const [y, m, d] = day.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + n));
};

// Google 설명(HTML일 수 있음) → 보통 글
function plain(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// 맞춰 보는 칸만 모은 모습 (D-day 표시 같은 위젯 전용 칸은 빼고)
const snap = (e) => JSON.stringify([e.title, e.start, e.end || e.start, e.time?.start || '', e.time?.end || '', e.memo || '', e.color || 'blue']);

function fromGoogle(g) {
  const out = {
    title: String(g.summary || '').trim().slice(0, 200) || '(제목 없음)',
    memo: plain(g.description).slice(0, 2000),
    color: COLOR_FROM_G[g.colorId] || 'blue',
  };
  if (g.start?.date) {
    out.start = g.start.date;
    out.end = g.end?.date ? addDay(g.end.date, -1) : g.start.date; // Google은 끝 날짜가 "다음 날"(미포함)
    out.time = null;
  } else {
    const s = new Date(g.start?.dateTime);
    const e = new Date(g.end?.dateTime || g.start?.dateTime);
    out.start = ymd(s);
    out.end = ymd(new Date(Math.max(s.getTime(), e.getTime() - 1))); // 자정 정각에 끝나면 그 전날까지
    out.time = { start: hm(s), end: hm(e) };
  }
  if (out.end < out.start) out.end = out.start;
  return out;
}

function toGoogle(e, tz) {
  const body = { summary: e.title, description: e.memo || '' };
  if (e.time?.start) {
    const s = localDate(e.start, e.time.start);
    let en = localDate(e.end || e.start, e.time.end || e.time.start);
    if (!(en > s)) en = new Date(s.getTime() + 60 * 60 * 1000); // 끝 시각이 없거나 앞서면 1시간
    body.start = { dateTime: s.toISOString(), timeZone: tz, date: null };
    body.end = { dateTime: en.toISOString(), timeZone: tz, date: null };
  } else {
    body.start = { date: e.start, dateTime: null, timeZone: null };
    body.end = { date: addDay(e.end || e.start, 1), dateTime: null, timeZone: null };
  }
  // 색: Google에서 고른 색이 위젯 색과 같은 계열이면 Google 색을 그대로 둠
  body.colorId = e.gColor && COLOR_FROM_G[e.gColor] === e.color ? e.gColor : COLOR_TO_G[e.color] ?? null;
  return body;
}

// 새로 만들 때는 빈 칸(null)을 보내지 않음
function forInsert(body) {
  const b = { ...body, start: { ...body.start }, end: { ...body.end } };
  for (const o of [b.start, b.end]) for (const k of Object.keys(o)) if (o[k] == null) delete o[k];
  if (b.colorId == null) delete b.colorId;
  return b;
}

// 그 일정 하나만의 문제(권한 없음·잘못된 값 등)인지 — 아니면(인터넷·한도·권한 전체 문제) 동기화를 멈추고 나중에 다시
const isEventError = (err) =>
  [400, 403, 404, 409, 410, 412].includes(err?.status) &&
  !/rateLimit|quota|insufficient|SCOPE|accessNotConfigured|SERVICE_DISABLED|has not been used/i.test(`${err.reason || ''} ${err.message || ''}`);

function linkTo(e, g) {
  e.googleId = g.id;
  e.gUpdated = g.updated || '';
  e.gColor = g.colorId || null;
  e.recurring = !!g.recurringEventId;
}

function pull(e, g, now) {
  Object.assign(e, fromGoogle(g));
  linkTo(e, g);
  e.updatedAt = now.getTime();
  e.gSnap = snap(e);
  delete e.gSkip;
}

/**
 * @param {object} o
 * @param {Array} o.events  내 일정 배열 (안의 일정 객체를 그대로 고침)
 * @param {{listEvents, insertEvent, patchEvent, deleteEvent}} o.api
 * @param {Date} [o.now]
 * @param {string} [o.tz]   예: 'Asia/Seoul'
 * @param {() => string} o.newId
 * @param {number} [o.pause] 쓰기 사이 쉬는 시간(ms) — Google 요청 한도 대비
 * @returns {Promise<{stats, remove: Set<string>, add: Array}>}  remove: 목록에서 뺄 id, add: 새로 넣을 일정
 */
async function syncEvents({ events, api, now = new Date(), tz = 'Asia/Seoul', newId, pause = 0 }) {
  const day0 = ymd(now);
  const from = addDay(day0, -PAST_DAYS);
  const to = addDay(day0, FUTURE_DAYS);
  const remote = (await api.listEvents(localDate(from).toISOString(), localDate(addDay(to, 1)).toISOString())).filter(
    (g) => g && g.id && g.status !== 'cancelled' && (!g.eventType || g.eventType === 'default')
  );
  const byId = new Map(remote.map((g) => [g.id, g]));
  const inWindow = (e) => (e.end || e.start) >= from && e.start <= to;
  const stats = { added: 0, updated: 0, removed: 0, pushed: 0, failed: 0 };
  const remove = new Set();
  const add = [];
  const used = new Set(events.filter((e) => e.googleId).map((e) => e.googleId));
  const rest = () => pause && new Promise((r) => setTimeout(r, pause));

  // 1) 위젯에서 지운 일정 → Google에서도 삭제
  for (const e of events) {
    if (!e.deleted || !e.googleId) continue;
    try {
      await api.deleteEvent(e.googleId);
      stats.pushed++;
    } catch (err) {
      if (!isEventError(err)) throw err;
      stats.failed++;
    }
    remove.add(e.id);
    await rest();
  }

  // 2) 짝이 없는 위젯 일정 ↔ 똑같은 Google 일정 짝짓기 (메모·색은 빈 쪽을 채움)
  const key = (x) => [x.title, x.start, x.end || x.start, x.time?.start || '', x.time?.end || ''].join('|');
  const free = new Map();
  for (const g of remote) {
    if (used.has(g.id)) continue;
    const k = key(fromGoogle(g));
    if (!free.has(k)) free.set(k, []);
    free.get(k).push(g);
  }
  for (const e of events) {
    if (e.deleted || e.googleId) continue;
    const g = free.get(key(e))?.shift();
    if (!g) continue;
    const r = fromGoogle(g);
    if (!e.memo && r.memo) e.memo = r.memo;
    if ((e.color || 'blue') === 'blue' && r.color !== 'blue') e.color = r.color;
    linkTo(e, g);
    e.gSnap = snap({ ...e, ...r }); // Google 쪽 모습 — 위젯 쪽이 다르면(메모·색) 아래 3)에서 Google로 보냄
    used.add(g.id);
  }

  // 3) 짝이 있는 일정: 바뀐 쪽을 반영
  for (const e of events) {
    if (e.deleted || !e.googleId || remove.has(e.id)) continue;
    const g = byId.get(e.googleId);
    if (!g) {
      if (inWindow(e)) {
        remove.add(e.id); // Google에서 지워짐 (또는 기간 밖으로 옮겨짐 → 기간 안으로 오면 다시 들어옴)
        stats.removed++;
      }
      continue;
    }
    const localChanged = e.gSnap != null && snap(e) !== e.gSnap;
    const remoteChanged = (g.updated || '') !== (e.gUpdated || '');
    if (localChanged && (!remoteChanged || (e.updatedAt || 0) >= Date.parse(g.updated || 0))) {
      const s = snap(e);
      try {
        const g2 = await api.patchEvent(e.googleId, toGoogle(e, tz));
        e.gUpdated = g2?.updated || g.updated || '';
        e.gColor = g2?.colorId || null;
        e.gSnap = s;
        stats.pushed++;
      } catch (err) {
        if (!isEventError(err)) throw err;
        if (err.status === 404 || err.status === 410) {
          remove.add(e.id);
          stats.removed++;
        } else {
          pull(e, g, now); // Google에서 고칠 수 없는 일정 → Google 내용으로 되돌림
          stats.failed++;
        }
      }
      await rest();
    } else if (remoteChanged || e.gSnap == null) {
      pull(e, g, now);
      stats.updated++;
    }
  }

  // 4) 위젯에서 새로 만든 일정 → Google에 추가
  for (const e of events) {
    if (e.deleted || e.googleId || remove.has(e.id)) continue;
    const s = snap(e);
    if (e.gSkip === s) continue; // 전에 Google이 거절한 내용 그대로면 다시 보내지 않음
    try {
      const g = await api.insertEvent(forInsert(toGoogle(e, tz)));
      linkTo(e, g);
      e.gSnap = s;
      delete e.gSkip;
      used.add(g.id);
      stats.pushed++;
    } catch (err) {
      if (!isEventError(err)) throw err;
      e.gSkip = s;
      stats.failed++;
    }
    await rest();
  }

  // 5) Google에만 있는 일정 → 위젯에 추가
  const t = now.getTime();
  for (const g of remote) {
    if (used.has(g.id)) continue;
    const e = { id: newId(), ...fromGoogle(g), origin: 'google', createdAt: t, updatedAt: t };
    linkTo(e, g);
    e.gSnap = snap(e);
    add.push(e);
    used.add(g.id);
    stats.added++;
  }

  return { stats, remove, add };
}

module.exports = { syncEvents, fromGoogle, toGoogle, forInsert, snap, plain, COLOR_TO_G, COLOR_FROM_G, PAST_DAYS, FUTURE_DAYS };
