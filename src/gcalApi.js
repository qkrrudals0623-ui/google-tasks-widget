// Google Calendar REST API (기본 캘린더 "primary"의 일정만)
const { getAccessToken } = require('./auth');

const BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

// Chromium 네트워크(학교망 프록시·인증서) + 20초 제한 — tasksApi.js와 같은 방식
let fetchImpl = globalThis.fetch;
try {
  const { net } = require('electron');
  if (net?.fetch) fetchImpl = net.fetch.bind(net);
} catch {}

async function call(method, url, body) {
  const token = await getAccessToken();
  const res = await fetchImpl(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error || {};
    const err = new Error(e.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.reason = [e.status, ...(e.errors || []).map((x) => x.reason), ...(e.details || []).map((x) => x.reason)]
      .filter(Boolean)
      .join(' ');
    throw err;
  }
  return json;
}

// timeMin·timeMax: ISO 시각. 반복 일정은 하나하나 펼쳐서(singleEvents) 받는다
async function listEvents(timeMin, timeMax) {
  const out = [];
  let pageToken;
  do {
    const q = new URLSearchParams({
      timeMin,
      timeMax,
      singleEvents: 'true',
      showDeleted: 'false',
      maxResults: '2500',
      ...(pageToken ? { pageToken } : {}),
    });
    const r = await call('GET', `${BASE}?${q}`);
    out.push(...(r?.items || []));
    pageToken = r?.nextPageToken;
  } while (pageToken);
  return out;
}

const insertEvent = (body) => call('POST', BASE, body);
const patchEvent = (id, body) => call('PATCH', `${BASE}/${encodeURIComponent(id)}`, body);
async function deleteEvent(id) {
  try {
    await call('DELETE', `${BASE}/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status === 404 || e.status === 410) return; // 이미 지워짐
    throw e;
  }
}

// 사용자에게 보여 줄 쉬운 오류 문장
function friendlyError(e) {
  const msg = String(e?.message || e);
  const why = `${e?.reason || ''} ${msg}`;
  if (msg === 'NOT_LOGGED_IN') return 'Google 로그인이 필요해요 — 다시 연결해 주세요';
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used in project|is disabled/i.test(why)) {
    return '구글 클라우드에서 Calendar API가 아직 꺼져 있어요 (위젯 관리자가 켜야 해요)';
  }
  if (/insufficient|ACCESS_TOKEN_SCOPE_INSUFFICIENT|PERMISSION_DENIED/i.test(why) && e?.status === 403) {
    return '캘린더 권한이 없어요 — 「다시 연결」을 누르고 캘린더 권한에 체크해 주세요';
  }
  if (e?.name === 'TimeoutError' || /fetch failed|net::ERR_/.test(msg)) return '인터넷 연결을 확인해 주세요';
  return msg;
}

module.exports = { listEvents, insertEvent, patchEvent, deleteEvent, friendlyError };
