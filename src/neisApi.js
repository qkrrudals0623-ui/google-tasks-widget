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

module.exports = { searchSchool, getMeals };
