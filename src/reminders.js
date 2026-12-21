// 알림 시각 계산: ① 수업 시작 전 알림  ② 할 일 마감 알림(아침 요약 + 마감 시간 전)
// main.js가 필요한 기능(deps)을 넘겨주고, 20초마다 tick()이 돈다. 같은 알림은 하루에 한 번만(settings.notifySent).
const bellLib = require('./bell');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// 할 일 세부정보 맨 앞의 "[마감시간 16:30]" 줄 (app.js splitNotes와 같은 규칙)
const META_RE = /^\[(시작일|마감시간) ([0-9:-]+)\]\n?/;
function dueTime(notes) {
  let rest = notes || '';
  for (let m; (m = META_RE.exec(rest)); rest = rest.slice(m[0].length)) {
    if (m[1] === '마감시간') return /^\d{2}:\d{2}$/.test(m[2]) ? m[2] : '';
  }
  return '';
}
const slim = (t, listId) => ({
  id: String(t?.id || ''),
  listId,
  title: String(t?.title || '').trim() || '(제목 없음)',
  due: typeof t?.due === 'string' ? t.due.slice(0, 10) : '',
  time: dueTime(t?.notes),
  done: t?.status === 'completed' || !!t?.deleted || !!t?.hidden,
});

const TASK_LEADS = [0, 5, 10, 15, 30, 60, 120];
function normTaskNotify(n) {
  const lead = Math.round(Number(n?.lead));
  return {
    morning: n?.morning !== false, // 아침에 "오늘 마감" 요약 (하루 한 번)
    morningAt: /^([01]\d|2[0-3]):[0-5]\d$/.test(n?.morningAt || '') ? n.morningAt : '08:30',
    before: n?.before !== false, // 마감 시간을 정한 할 일은 그 시간 전에
    lead: TASK_LEADS.includes(lead) ? lead : 30,
  };
}
const leadText = (m) => (m >= 60 && m % 60 === 0 ? `${m / 60}시간` : `${m}분`);

/**
 * @param {object} d
 * @param {() => object} d.getSettings          settings (bell·taskNotify·notifySent 사용)
 * @param {() => void} d.saveSettings
 * @param {(n: {title, body, onClick}) => void} d.notify
 * @param {(date: string, day: number, period: number) => Array|null} d.lessonAt  그 칸의 수업 [] (null = 이번 주 시간표 없음)
 * @param {() => boolean} d.hasTimetable          알림에 쓸 시간표가 정해져 있는지
 * @param {(date: string) => Promise<boolean>} d.isHoliday  나이스 휴업일·공휴일(방학 포함)
 * @param {() => boolean} d.loggedIn
 * @param {() => Promise<Array<{listId, tasks}>>} d.fetchAllTasks
 * @param {() => void} d.openTasks
 * @param {() => void} d.openTimetable
 */
function createReminders(d) {
  const lists = new Map(); // listId -> 할 일(간추림)
  let tasksAt = 0; // 마지막으로 모든 목록을 받은 시각
  let tasksTry = 0;
  let holiday = { date: '', value: false, at: 0 };

  function store(today) {
    const s = d.getSettings();
    if (s.notifySent?.date !== today || !Array.isArray(s.notifySent.keys)) s.notifySent = { date: today, keys: [] };
    return s.notifySent;
  }
  const wasSent = (today, key) => store(today).keys.includes(key);
  function markSent(today, key) {
    const st = store(today);
    if (st.keys.includes(key)) return;
    st.keys.push(key);
    d.saveSettings();
  }

  async function isHolidayToday(today) {
    if (holiday.date === today && Date.now() - holiday.at < 3 * 60 * 60 * 1000) return holiday.value;
    let value = false;
    try {
      value = !!(await d.isHoliday(today));
    } catch {}
    holiday = { date: today, value, at: Date.now() };
    return value;
  }

  // ① 수업 시작 전 알림 (빈 시간·휴일·방학은 알리지 않음)
  async function classTick(now, today) {
    const bell = d.getSettings().bell;
    if (!bell?.notify || !bellLib.hasBell(bell)) return;
    const di = bellLib.weekdayIndex(now);
    if (di < 0) return;
    const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    for (const x of bellLib.daySchedule(bell, di)) {
      if (!x) continue;
      const at = x.s - bell.lead;
      if (nowMin < at || nowMin >= Math.max(at + 1, x.s)) continue; // 알릴 때가 아님 (지나간 건 알리지 않음)
      const key = 'c' + x.p;
      if (wasSent(today, key)) continue;
      markSent(today, key);
      if (await isHolidayToday(today)) continue;
      let items;
      try {
        items = d.lessonAt(today, di, x.p);
      } catch {
        continue;
      }
      if (items === null && d.hasTimetable()) continue; // 시간표가 이번 주 것이 아님 (방학 등)
      if (Array.isArray(items) && !items.length) continue; // 빈 시간
      const when = bellLib.fromMin(x.s);
      d.notify({
        title: bell.lead ? `🔔 ${bell.lead}분 뒤 ${x.p + 1}교시 (${when})` : `🔔 ${x.p + 1}교시 시작 (${when})`,
        body: items?.length
          ? items.map((it) => [it.subject, it.sub].filter(Boolean).join(' · ')).join('\n')
          : `${x.p + 1}교시 수업 시간이에요`,
        onClick: d.openTimetable,
      });
    }
  }

  async function refreshTasks() {
    tasksTry = Date.now();
    const all = await d.fetchAllTasks();
    lists.clear();
    for (const { listId, tasks } of all) lists.set(listId, (tasks || []).map((t) => slim(t, listId)));
    tasksAt = Date.now();
  }
  // 할 일 창이 새로 받은 목록 (가장 최신이므로 바로 반영)
  function seen(listId, tasks) {
    if (!listId || !Array.isArray(tasks)) return;
    lists.set(String(listId), tasks.map((t) => slim(t, String(listId))));
  }
  const active = () => [...lists.values()].flat().filter((t) => !t.done && t.due);
  const byTime = (a, b) => (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title, 'ko');

  // ② 할 일 마감 알림
  async function taskTick(now, today) {
    const tn = d.getSettings().taskNotify;
    if (!tn || (!tn.morning && !tn.before) || !d.loggedIn()) return;
    const hhmm = pad(now.getHours()) + ':' + pad(now.getMinutes());
    const morningDue = tn.morning && hhmm >= tn.morningAt && now.getHours() < 21 && !wasSent(today, 'm');
    const age = Date.now() - tasksAt;
    if ((age > 20 * 60 * 1000 || (morningDue && age > 5 * 60 * 1000)) && Date.now() - tasksTry > 2 * 60 * 1000) {
      try {
        await refreshTasks();
      } catch {}
    }
    // 아침 요약은 모든 목록을 30분 안에 받아 둔 경우에만 (못 받았으면 다음 확인 때 다시)
    if (morningDue && tasksAt && Date.now() - tasksAt < 30 * 60 * 1000) {
      markSent(today, 'm');
      const list = active();
      const dueToday = list.filter((t) => t.due === today).sort(byTime);
      const overdue = list.filter((t) => t.due < today).sort((a, b) => a.due.localeCompare(b.due));
      if (dueToday.length || overdue.length) {
        const shown = dueToday.length ? dueToday : overdue;
        d.notify({
          title: dueToday.length
            ? `📋 오늘 마감 할 일 ${dueToday.length}개` + (overdue.length ? ` · 지난 기한 ${overdue.length}개` : '')
            : `📋 기한이 지난 할 일 ${overdue.length}개`,
          body: shown.slice(0, 3).map((t) => '· ' + t.title + (t.time ? ` (${t.time})` : '')).join('\n') +
            (shown.length > 3 ? `\n외 ${shown.length - 3}개` : ''),
          onClick: d.openTasks,
        });
      }
    }

    if (tn.before) {
      const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
      for (const t of active()) {
        if (t.due !== today || !t.time) continue;
        const due = bellLib.toMin(t.time);
        const at = due - tn.lead;
        if (nowMin < at || nowMin >= Math.max(at + 1, due)) continue;
        const key = 't' + t.id + '@' + t.time;
        if (wasSent(today, key)) continue;
        markSent(today, key);
        d.notify({
          title: tn.lead ? `⏰ ${leadText(tn.lead)} 뒤 마감 (${t.time})` : `⏰ 지금 마감 (${t.time})`,
          body: t.title,
          onClick: d.openTasks,
        });
      }
    }
  }

  let busy = false;
  async function tick(now = new Date()) {
    if (busy) return;
    busy = true;
    try {
      const today = ymd(now);
      await classTick(now, today).catch(() => {});
      await taskTick(now, today).catch(() => {});
    } finally {
      busy = false;
    }
  }

  let timer = null;
  function start() {
    clearInterval(timer);
    timer = setInterval(() => tick(), 20 * 1000);
    setTimeout(() => tick(), 15 * 1000);
  }

  return { start, tick, seen, refreshTasks };
}

module.exports = { createReminders, normTaskNotify, dueTime, TASK_LEADS };
