// 수업 시간(교시별 시작 시각) — 요일마다 다르게 정할 수 있다. 시간표 위젯의 "지금 수업" 강조와 수업 알림에 쓴다.
// settings.bell = {
//   periods: 하루 교시 수(1~10),
//   days: [월..금][교시 0..9] = 'HH:MM' | '' (빈칸 = 그 교시 시각 모름),
//   len: [월..금] 수업 시간(분),
//   notify: 수업 알림 켜기, lead: 몇 분 전에 알릴지, source: 알림에 쓸 시간표('' 자동 | 'my' | 'teacher:번호')
// }
const DAYS = 5;
const MAX_P = 10;
const LEADS = [0, 1, 2, 3, 5, 10];

const pad = (n) => String(n).padStart(2, '0');
const int = (v) => Math.round(Number(v));

// "9:00", "09:00", "900", "0900", "9", "9시", "9시 30분", "13.20" → "09:00". 학교 시간이라 1~6시는 오후로 본다(1:20 → 13:20)
function normTime(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, '');
  if (!s) return '';
  const m = s.match(/^(\d{1,2})[:.시](\d{1,2})?분?$/) || s.match(/^(\d{1,2})(\d{2})$/) || s.match(/^(\d{1,2})$/);
  if (!m) return '';
  let h = int(m[1]);
  const mi = int(m[2] || 0);
  if (h >= 1 && h < 7) h += 12;
  if (h > 23 || mi > 59) return '';
  return pad(h) + ':' + pad(mi);
}

const toMin = (t) => {
  const m = /^(\d{2}):(\d{2})$/.exec(t || '');
  return m ? int(m[1]) * 60 + int(m[2]) : null;
};
const fromMin = (n) => pad(Math.floor(n / 60) % 24) + ':' + pad(n % 60);

function normBell(b) {
  const periods = Math.max(1, Math.min(MAX_P, int(b?.periods) || 7));
  const days = [];
  const len = [];
  for (let d = 0; d < DAYS; d++) {
    // 10교시까지 모두 보관 (교시 수를 줄였다 늘려도 입력이 지워지지 않게)
    days.push(Array.from({ length: MAX_P }, (_, p) => normTime(b?.days?.[d]?.[p])));
    const l = int(b?.len?.[d]);
    len.push(l >= 10 && l <= 180 ? l : 45);
  }
  return {
    periods,
    days,
    len,
    notify: b?.notify !== false,
    lead: LEADS.includes(int(b?.lead)) ? int(b.lead) : 5,
    source: typeof b?.source === 'string' && /^(|my|teacher:\d+)$/.test(b.source) ? b.source : '',
  };
}

// 그 요일(0=월..4=금)의 교시별 { p, s, e } (분 단위 시작·끝). 시각이 없는 교시는 null
function daySchedule(bell, d) {
  if (!(d >= 0 && d < DAYS)) return [];
  const out = [];
  for (let p = 0; p < bell.periods; p++) {
    const s = toMin(bell.days[d][p]);
    out.push(s == null ? null : { p, s, e: s + bell.len[d] });
  }
  return out;
}

const hasBell = (bell) => bell.days.some((row) => row.slice(0, bell.periods).some(Boolean));

// 월=0 … 금=4, 주말은 -1
const weekdayIndex = (date) => {
  const d = (date.getDay() + 6) % 7;
  return d < DAYS ? d : -1;
};

module.exports = { normTime, normBell, daySchedule, hasBell, toMin, fromMin, weekdayIndex, LEADS, MAX_P };
