// NEIS 교육정보 개방 포털 Open API (https://open.neis.go.kr)
// 인증키 없이도 호출 가능 (트래픽 제한이 있으므로 필요하면 설정에 KEY 입력)
const BASE = 'https://open.neis.go.kr/hub/';

// Electron의 net.fetch는 Chromium 네트워크 스택을 써서 Windows 인증서 저장소·시스템 프록시를 따릅니다.
// (학교망처럼 HTTPS 검사 프록시가 있는 환경에서 Node 기본 fetch는 SELF_SIGNED_CERT_IN_CHAIN 오류가 남)
let fetchImpl = globalThis.fetch;
try {
  const { net } = require('electron');
  if (net?.fetch) fetchImpl = net.fetch.bind(net);
} catch {}

// 인증키가 없으면 NEIS는 최대 5건만 돌려줌 (pIndex를 바꿔도 같은 5건) → 급식은 하루 단위로 조회
async function call(service, params, apiKey) {
  const qs = new URLSearchParams({ Type: 'json', pIndex: '1', pSize: apiKey ? '100' : '5', ...params });
  if (apiKey) qs.set('KEY', apiKey);
  const res = await fetchImpl(BASE + service + '?' + qs, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`NEIS 서버 오류 (${res.status})`);
  const json = await res.json();
  const body = json[service];
  if (!body) {
    // 데이터 없음: {"RESULT":{"CODE":"INFO-200",...}}
    const r = json.RESULT;
    if (r?.CODE === 'INFO-200') return { total: 0, rows: [] };
    throw new Error(r?.MESSAGE || 'NEIS 응답을 해석할 수 없습니다');
  }
  const code = body[0].head[1].RESULT.CODE;
  if (code !== 'INFO-000') throw new Error(body[0].head[1].RESULT.MESSAGE);
  return { total: body[0].head[0].list_total_count, rows: body[1].row };
}

async function searchSchool(name, apiKey) {
  const { total, rows } = await call('schoolInfo', { SCHUL_NM: name }, apiKey);
  return { total, schools: rows.map((r) => ({
    officeCode: r.ATPT_OFCDC_SC_CODE,
    schoolCode: r.SD_SCHUL_CODE,
    name: r.SCHUL_NM,
    kind: r.SCHUL_KND_SC_NM,
    office: r.ATPT_OFCDC_SC_NM,
    address: r.ORG_RDNMA,
  })) };
}

const clean = (s) => (s || '').split(/<br\s*\/?>/i).map((x) => x.trim()).filter(Boolean);

// date: 'YYYYMMDD' (하루 최대 조식·중식·석식 3건이라 인증키 없이도 5건 제한에 걸리지 않음)
async function getMeals(officeCode, schoolCode, date, apiKey) {
  const { rows } = await call(
    'mealServiceDietInfo',
    { ATPT_OFCDC_SC_CODE: officeCode, SD_SCHUL_CODE: schoolCode, MLSV_YMD: date },
    apiKey
  );
  return rows.sort((a, b) => a.MMEAL_SC_CODE.localeCompare(b.MMEAL_SC_CODE)).map((r) => ({
    date: r.MLSV_YMD,
    type: r.MMEAL_SC_NM, // 조식/중식/석식
    typeCode: r.MMEAL_SC_CODE,
    dishes: clean(r.DDISH_NM).map((d) => {
      // "닭살미역국 (15)" → name, allergy [15]
      const m = d.match(/^(.*?)\s*\(([\d.\s]+)\)\s*$/);
      return m
        ? { name: m[1].trim(), allergy: m[2].split('.').map((x) => x.trim()).filter(Boolean) }
        : { name: d, allergy: [] };
    }),
    calories: r.CAL_INFO,
    nutrition: clean(r.NTR_INFO),
    origin: clean(r.ORPLC_INFO).filter((x) => !/^비고\s*:\s*$/.test(x)),
    count: r.MLSV_FGR,
  }));
}

// ---------- 학사일정 (SchoolSchedule) ----------
const ymdOf = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));

// 인증키가 없으면 5건까지만 오지만 list_total_count(전체 건수)는 알려 줌
// → 받은 건수가 전체보다 적으면 기간을 반으로 나눠 다시 조회 (하루에 6건 이상이면 5건까지만)
async function scheduleRange(params, from, to, apiKey) {
  const { total, rows } = await call('SchoolSchedule', { ...params, AA_FROM_YMD: from, AA_TO_YMD: to }, apiKey);
  if (rows.length >= total) return rows;
  if (apiKey) {
    // 인증키가 있으면 페이지 넘김이 됨 (pSize 100)
    const all = [...rows];
    for (let p = 2; all.length < total && p <= 20; p++) {
      const r = await call('SchoolSchedule', { ...params, AA_FROM_YMD: from, AA_TO_YMD: to, pIndex: String(p) }, apiKey);
      if (!r.rows.length) break;
      all.push(...r.rows);
    }
    return all;
  }
  if (from === to) return rows;
  const a = dateOf(from), b = dateOf(to);
  const mid = new Date(a.getTime() + Math.floor((b - a) / 86400000 / 2) * 86400000);
  const next = new Date(mid);
  next.setDate(next.getDate() + 1);
  const [left, right] = await Promise.all([
    scheduleRange(params, from, ymdOf(mid), apiKey),
    scheduleRange(params, ymdOf(next), to, apiKey),
  ]);
  return [...left, ...right];
}

// from/to: 'YYYYMMDD'
async function getSchedule(officeCode, schoolCode, from, to, apiKey) {
  const rows = await scheduleRange({ ATPT_OFCDC_SC_CODE: officeCode, SD_SCHUL_CODE: schoolCode }, from, to, apiKey);
  const gradeKeys = ['ONE', 'TW', 'THREE', 'FR', 'FIV', 'SIX'];
  const seen = new Set();
  return rows
    .map((r) => {
      // 'Y' 해당, 'N' 해당 없음, '*' 그 학년이 없는 학교급
      const flags = gradeKeys.map((k) => r[`${k}_GRADE_EVENT_YN`]);
      const exist = flags.filter((f) => f === 'Y' || f === 'N').length;
      const grades = flags.map((f, i) => (f === 'Y' ? i + 1 : 0)).filter(Boolean);
      return {
        date: r.AA_YMD,
        name: (r.EVENT_NM || '').trim(),
        content: (r.EVENT_CNTNT || '').trim(),
        kind: r.SBTR_DD_SC_NM || '', // 휴업일 / 공휴일 / 해당없음
        holiday: r.SBTR_DD_SC_NM === '휴업일' || r.SBTR_DD_SC_NM === '공휴일',
        grades: grades.length && grades.length < exist ? grades : [], // 일부 학년만 해당할 때만
      };
    })
    .filter((e) => {
      const k = e.date + '|' + e.name;
      if (!e.name || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

module.exports = { searchSchool, getMeals, getSchedule };
