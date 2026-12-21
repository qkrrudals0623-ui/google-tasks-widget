# 학교 위젯 — 에이전트 작업 지침

하나의 Electron 앱(설치 파일 1개, 표시 이름 "학교 위젯" — 내부 productName "Google Tasks Widget"은 설정 폴더·자동 실행 유지를 위해 바꾸지 않는다) 안에 위젯 여러 개가 들어 있다. 사용자는 교사이며 개발자가 아니다 — 한국어로, 짧고 쉽게.

**2026-12-16부터 에이전트 하나(메인 채팅)가 모든 위젯과 배포를 맡는다.** 위젯별 하위 에이전트는 토큰을 많이 써서
사용자 요청으로 정리했다. 아래 표는 "어느 기능이 어느 파일에 있는지" 안내로 사용한다.
(나중에 다시 여러 에이전트가 함께 일하게 되면 아래 공용 파일 규칙을 그대로 따른다.)

## 기능별 파일

| 위젯 | 담당 파일 (자유롭게 수정) |
|---|---|
| ✓ 할 일 (메인 창, Google Tasks) | `src/renderer/index.html`·`app.js`의 할 일 부분, `src/tasksApi.js`, `src/auth.js` |
| 📅 시간표 (컴시간 알리미) | `src/comcigan.js`, `src/renderer/timetable.*` |
| 🍱 급식 (NEIS) | `src/renderer/meal.*`, `src/neisApi.js`의 급식·학교 검색 |
| 🗓 학사일정 (NEIS) | `src/renderer/calendar.*`, `src/neisApi.js`의 학사일정 |
| 📋 명렬표 | `src/renderer/roster.*`, `src/xlsx.js` |
| 🤖 AI 사용량 | `src/aiUsage.js`, `src/renderer/usage.*` |
| 📨 메신저 쪽지 → 할 일 | `src/messenger/*`, 설정 화면의 📨 부분 |
| 총괄(메인) | `src/main.js` 뼈대, `src/preload.js`, 설정 화면 공통, `style.css`, `fonts.css`, `theme-*.css`, `package.json`, `.github/`, `README.md`, 배포 |

## 공용 파일 수정 규칙
- `main.js`, `preload.js`, `index.html`/`app.js`(설정 화면), `theme-light.css`/`theme-dark.css`, `README.md`는 여러 에이전트가 함께 쓴다.
  **수정 직전에 다시 읽고, 자기 위젯 부분만 작은 Edit로** 바꾼다. 파일 전체를 다시 쓰거나 남의 변경을 되돌리지 않는다.
- 설정은 `settings.<위젯>`(main.js) 아래에, IPC 채널은 `<위젯>-*` 접두어로, preload는 위젯별 객체(`window.meal`, `window.cal`, `window.roster` …)로 둔다.
- 저장은 `writeJsonSafe` / `readJsonSafe`(main.js)를 쓴다 — 전원이 꺼져도 설정이 깨지지 않게.
- 새 창 HTML에는 `fonts.css`, `theme-light.css`, `theme-dark.css`를 넣고, 카드 배경은 `rgba(…, var(--card-alpha, 0.94))`.
  다크 테마는 무채색(빨강은 경고에만). 테마·글꼴·투명도는 preload가 자동 적용.
- 창 위치·크기는 `moved`/`resized` 때 저장하고, 시작할 때 복원한다(재부팅·업데이트 후에도 유지).

## 금지
- **git commit / tag / push / `npm version` / 설치 파일 빌드는 총괄만 한다.** 담당 에이전트는 작업을 마치면
  `node --check`로 검사하고, 사용자에게 바뀐 점을 짧게 알린 뒤 "메인 채팅에 '배포해줘'라고 말씀해 주세요"라고 안내한다.
- 공개 저장소이므로 실제 학생 이름·쪽지 내용·인증 정보는 소스/README/커밋에 넣지 않는다(예시는 "홍길동" 같은 가상 이름).
- 사용자가 설치한 위젯(`%LOCALAPPDATA%\Programs\google-tasks-widget`)과 시작 프로그램 레지스트리는 건드리지 않는다.
  개발 버전 실행(`"%APPDATA%\npm\node_modules\electron\dist\electron.exe" "<이 폴더>"`)은 설치 버전이 켜져 있으면
  바로 꺼진다 — 화면 확인이 필요하면 사용자에게 먼저 묻는다.
- 출결 스튜디오(`..\출결 프로그램`)와는 연동하지 않는다(사용자 결정).

## 배포 (총괄)
`npm version patch|minor` → `git push origin main v<새버전>` (**--follow-tags 금지**: 자동 정리로 지운 옛 태그가 되살아남) → GitHub Actions가 설치 파일을 Releases에 올림 →
설치된 위젯이 자동 업데이트(설정 > 업데이트 확인). 다운로드: https://github.com/qkrrudals0623-ui/google-tasks-widget/releases/latest
