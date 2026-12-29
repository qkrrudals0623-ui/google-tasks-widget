// 설정 백업 파일 (.json 하나): 설정 + 명렬표 + 내 일정. PC를 바꿀 때 옮기는 용도.
// 넣지 않는 것: Google 로그인 정보, 쪽지 내용, 이 PC에서만 의미 있는 기록(설치 경로·마지막 실행 기록 등),
//              Google 캘린더에서 가져온 일정(구글에 그대로 있으므로 다시 연결하면 돌아옴)
const KIND = 'school-widget-backup';

const clone = (o) => JSON.parse(JSON.stringify(o ?? null));

// 내 일정에서 Google 연결 정보를 뗀다 (다른 계정에 연결해도 일정이 지워지지 않게 — 다시 연결하면 같은 제목·날짜끼리 짝지음)
function unlinkEvent(e) {
  const { googleId, gUpdated, gSnap, gColor, gSkip, recurring, origin, ...rest } = e || {};
  return rest;
}

function makeBackup({ settings, roster, events, localTasks, version }) {
  const s = clone(settings) || {};
  for (const k of ['lastSeenVersion', 'notifySent', 'gcal', 'setupDone']) delete s[k];
  if (s.messenger) {
    for (const k of ['cliPath', 'aiSig', 'aiLast', 'last', 'cleanLast']) delete s.messenger[k];
  }
  return {
    kind: KIND,
    version: 1,
    appVersion: version || '',
    createdAt: new Date().toISOString(),
    settings: s,
    roster: clone(roster),
    // 「이 PC에만 저장」 모드의 할 일 (그 모드에서는 이 PC의 파일이 유일한 사본)
    localTasks: localTasks && Array.isArray(localTasks.lists) ? clone(localTasks) : null,
    calendarEvents: (Array.isArray(events) ? events : [])
      .filter((e) => e && !e.deleted && e.origin !== 'google')
      .map(unlinkEvent),
  };
}

// 불러온 JSON 검사 → { settings, roster, events, createdAt, appVersion }
function readBackup(json) {
  if (!json || json.kind !== KIND || !json.settings || typeof json.settings !== 'object' || Array.isArray(json.settings)) {
    throw new Error('학교 위젯 백업 파일이 아니에요');
  }
  const s = clone(json.settings);
  for (const k of ['lastSeenVersion', 'notifySent', 'gcal', 'setupDone']) delete s[k];
  if (s.messenger) delete s.messenger.cliPath;
  return {
    settings: s,
    roster: json.roster && typeof json.roster === 'object' ? clone(json.roster) : null,
    localTasks: json.localTasks && Array.isArray(json.localTasks.lists) && json.localTasks.tasks ? clone(json.localTasks) : null,
    events: Array.isArray(json.calendarEvents)
      ? json.calendarEvents.filter((e) => e && typeof e === 'object' && !e.deleted && e.origin !== 'google').map(unlinkEvent)
      : null,
    createdAt: String(json.createdAt || ''),
    appVersion: String(json.appVersion || ''),
  };
}

module.exports = { makeBackup, readBackup, unlinkEvent, KIND };
