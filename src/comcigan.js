// 컴시간 알리미(alrimi.exe)가 PC에 저장해 두는 시간표 파일(dat\tmp\*.kim)을 읽는다.
//
// 파일 형식 (리버스 엔지니어링, 2026-12 기준)
// - 교사명.kim   : CP949, "^이름^이름..." (1번 교사부터)
// - 과목명.kim   : CP949, "$전체이름^약칭$..." (1번 과목부터)
// - 주간일자.kim : 주당 1452바이트 레코드
//     +2  double  해당 주 월요일 (VB 날짜: 1899-12-30부터 일수)
//     int16[6 + 4*요일 + (학년-1)]  그날 학년별 교시 수 (요일 1=월..5=금, 0이면 휴일)
// - dayhour.kim  : 주당 11340개 int32 (= 180블록 x 63칸)
//     학급 블록 = (학년-1)*60 + (반-1)*2, 칸 = 교시*7 + 요일
//     값 = 과목번호*1000 + 교사번호 (0 = 빈 시간)
const fs = require('fs');
const path = require('path');

const WEEK_REC = 1452;
const WEEK_INTS = 11340;
const BLOCK = 63;
const MAX_GRADE = 3;
const MAX_CLASS = 30;
const MAX_PERIOD = 8;

function candidateDirs(custom) {
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const vs = path.join(process.env.LOCALAPPDATA || '', 'VirtualStore');
  return [
    custom,
    path.join(pf86, '알림이', 'dat', 'tmp'),
    path.join(pf, '알림이', 'dat', 'tmp'),
    path.join(vs, 'Program Files (x86)', '알림이', 'dat', 'tmp'),
  ].filter(Boolean);
}

function findDataDir(custom) {
  return candidateDirs(custom).find((d) => fs.existsSync(path.join(d, 'dayhour.kim'))) || null;
}

const dec = new TextDecoder('euc-kr');
const readText = (f) => dec.decode(fs.readFileSync(f));

function readInts(f) {
  const b = fs.readFileSync(f);
  const a = new Int32Array(b.length >> 2);
  for (let i = 0; i < a.length; i++) a[i] = b.readInt32LE(i * 4);
  return a;
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const classBlock = (g, c) => (g - 1) * 60 + (c - 1) * 2;

let cache = null; // { key, data }

function load(customDir) {
  const dir = findDataDir(customDir);
  if (!dir) throw new Error('NO_COMCIGAN');
  const files = ['dayhour.kim', '주간일자.kim', '교사명.kim', '과목명.kim'].map((f) => path.join(dir, f));
  const key = dir + '|' + files.map((f) => fs.statSync(f).mtimeMs).join('|');
  if (cache?.key === key) return cache.data;

  const [dh, wkFile, tFile, sFile] = files;
  const teachers = readText(tFile).split('^'); // [0] = ''
  const subjects = readText(sFile).split('$').map((s) => {
    const [full, short] = s.split('^');
    return { full: full || '', short: short || full || '' };
  });

  const wb = fs.readFileSync(wkFile);
  const weeks = [];
  for (let r = 0; (r + 1) * WEEK_REC <= wb.length; r++) {
    const o = r * WEEK_REC;
    const days = wb.readDoubleLE(o + 2);
    if (!days) continue;
    const monday = new Date(1899, 11, 30 + Math.round(days));
    const periods = {}; // day -> [g1, g2, g3]
    for (let d = 1; d <= 5; d++) {
      periods[d] = [];
      for (let g = 1; g <= MAX_GRADE; g++) periods[d].push(wb.readInt16LE(o + 2 * (6 + 4 * d + g - 1)));
    }
    weeks.push({ index: r, monday: ymd(monday), periods });
  }

  const grid = readInts(dh);
  const nWeeks = Math.floor(grid.length / WEEK_INTS);

  // 어느 주에든 수업이 있는 학급만 목록에 올린다
  const classes = [];
  for (let g = 1; g <= MAX_GRADE; g++) {
    for (let c = 1; c <= MAX_CLASS; c++) {
      const b = classBlock(g, c) * BLOCK;
      let used = false;
      for (let w = 0; w < nWeeks && !used; w++) {
        for (let i = 0; i < BLOCK; i++) if (grid[w * WEEK_INTS + b + i]) { used = true; break; }
      }
      if (used) classes.push({ g, c });
    }
  }

  const data = {
    dir,
    teachers: teachers.map((name, id) => ({ id, name })).filter((t) => t.id > 0 && t.name),
    teacherNames: teachers,
    subjects,
    classes,
    weeks: weeks.filter((w) => w.index < nWeeks),
    grid,
  };
  cache = { key, data };
  return data;
}

// 오늘이 속한 주 (주말이면 다음 주, 범위 밖이면 가장 가까운 주)
function currentWeekIndex(weeks, today = new Date()) {
  if (!weeks.length) return -1;
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (t.getDay() === 6) t.setDate(t.getDate() + 2);
  if (t.getDay() === 0) t.setDate(t.getDate() + 1);
  const key = ymd(t);
  let best = weeks[0];
  for (const w of weeks) if (w.monday <= key) best = w;
  return best.index;
}

/**
 * @param {{mode:'teacher'|'class', target:string|number}} sel  교사: 교사번호, 학급: "학년-반"
 * @returns {{week, weeks, periods:number, days:[{date, off}], cells:[[{subject, sub}[]]]}}
 */
function timetable(sel, weekIndex, customDir) {
  const data = load(customDir);
  if (weekIndex == null || !data.weeks.some((w) => w.index === weekIndex)) {
    weekIndex = currentWeekIndex(data.weeks);
  }
  const week = data.weeks.find((w) => w.index === weekIndex);
  const base = weekIndex * WEEK_INTS;
  const subj = (v) => data.subjects[Math.floor(v / 1000)]?.short || '?';

  // cells[교시 1..8][요일 1..5] = 수업 목록
  const cells = Array.from({ length: MAX_PERIOD + 1 }, () => Array.from({ length: 6 }, () => []));
  let maxP = 0;

  if (sel.mode === 'class') {
    const [g, c] = String(sel.target).split('-').map(Number);
    const b = base + classBlock(g, c) * BLOCK;
    for (let p = 1; p <= MAX_PERIOD; p++) {
      for (let d = 1; d <= 5; d++) {
        const v = data.grid[b + p * 7 + d];
        if (!v) continue;
        cells[p][d].push({ subject: subj(v), sub: data.teacherNames[v % 1000] || '' });
        maxP = Math.max(maxP, p);
      }
    }
    for (let d = 1; d <= 5; d++) maxP = Math.max(maxP, week.periods[d][g - 1] || 0);
  } else {
    const tid = Number(sel.target);
    for (const { g, c } of data.classes) {
      const b = base + classBlock(g, c) * BLOCK;
      for (let p = 1; p <= MAX_PERIOD; p++) {
        for (let d = 1; d <= 5; d++) {
          const v = data.grid[b + p * 7 + d];
          if (!v || v % 1000 !== tid) continue;
          const cell = cells[p][d];
          const s = subj(v);
          const same = cell.find((x) => x.subject === s);
          if (same) same.sub += `, ${g}-${c}`; // 합반
          else cell.push({ subject: s, sub: `${g}-${c}` });
          maxP = Math.max(maxP, p);
        }
      }
    }
    for (let d = 1; d <= 5; d++) maxP = Math.max(maxP, ...week.periods[d]);
  }

  const days = [];
  for (let d = 1; d <= 5; d++) {
    const [y, m, dd] = week.monday.split('-').map(Number);
    const date = ymd(new Date(y, m - 1, dd + d - 1));
    days.push({ date, off: week.periods[d].every((n) => !n) });
  }

  return {
    week: { index: week.index, monday: week.monday },
    weekIndexes: data.weeks.map((w) => w.index),
    periods: Math.max(maxP, 1),
    days,
    cells: cells.slice(1, Math.max(maxP, 1) + 1).map((row) => row.slice(1)),
  };
}

function options(customDir) {
  const data = load(customDir);
  return {
    dir: data.dir,
    teachers: data.teachers,
    classes: data.classes.map(({ g, c }) => `${g}-${c}`),
  };
}

function dataFiles(customDir) {
  const dir = findDataDir(customDir);
  return dir ? [path.join(dir, 'dayhour.kim'), path.join(dir, '주간일자.kim')] : [];
}

module.exports = { findDataDir, options, timetable, dataFiles };
