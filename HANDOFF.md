# HANDOFF — 학교 위젯 (2026-12-22, v1.22.2 배포)

다음 세션은 이 파일과 `AGENTS.md`(파일 위치표·공용 규칙)를 먼저 읽고, **요청한 작업에 관련된 파일만** 열어 볼 것.

## 사용자
- 중학교 교사(개발자 아님). **한국어, 짧고 쉽게.** 결과는 표·목록으로 간단히.
- **배포만 하고 사용자 PC는 업데이트하지 말 것.** 사용자가 위젯의 ⚙ 설정 → 업데이트 확인으로 직접 받는다.
- 출결 스튜디오(`..\출결 프로그램`)와는 연동하지 않기로 결정.

## 프로젝트
- Windows용 Electron 앱 하나에 위젯 여러 개. 표시 이름 **"학교 위젯"**.
- 저장소: https://github.com/qkrrudals0623-ui/google-tasks-widget (**공개** — 실제 학생 이름·쪽지 내용·인증 정보 금지)
- 다운로드: https://github.com/qkrrudals0623-ui/google-tasks-widget/releases/latest
- 폴더가 구글 드라이브(G:) 안 → **node_modules를 여기 설치하지 말 것**(동기화로 매우 느림). Electron은 전역 설치(`%APPDATA%\npm\node_modules\electron`).

## 실행·검사·배포
| 할 일 | 방법 |
|---|---|
| 문법·화면 ID 검사 | `node scripts/check.js` (배포 빌드 전에 GitHub Actions에서도 자동 실행, 실패하면 배포 중단) |
| 개발 버전 실행 | `"%APPDATA%\npm\node_modules\electron\dist\electron.exe" "<이 폴더>"` — **설치 버전이 켜져 있으면 바로 꺼짐**(같은 단일 실행 잠금). 사용자 설치본은 끄지 말 것 |
| 화면 미리보기(권장) | 임시 폴더에 `src/renderer`를 복사하고, 가짜 `window.cal` 등을 노출하는 preload로 창 하나만 띄워 `capturePage()` → PNG 확인. 한 프로세스에 창 여러 개를 연달아 띄우면 로드 실패하므로 **보기마다 프로세스 1개** |
| 배포 | 커밋 → `npm version patch|minor -m "Release v%s"` → `git push origin main v<버전>` (**`--follow-tags` 금지**: 자동 정리로 지운 옛 태그가 되살아남). Actions가 설치 파일 빌드 → Releases 게시 → 최신 10개만 남기고 정리 |
| 커밋 메시지 | PowerShell에서 큰따옴표 섞인 메시지는 깨짐 → 임시 파일에 써서 `git commit -F` |
| 빌드 확인 | API는 학교망에서 호출 제한 걸림 → `https://github.com/<repo>/actions` 페이지의 `aria-label="... Run N of Release ..."`를 curl로 확인. 상태 글: `queued` → `currently running` → `completed successfully`(기다릴 때는 completed/fail이 나올 때까지). 끝나면 `releases/expanded_assets/v<버전>`에 설치 파일·`latest.yml`이 있는지 확인 |

## 주요 파일
| 파일 | 역할 |
|---|---|
| `src/main.js` | 창·트레이·설정 저장(`writeJsonSafe`/`readJsonSafe`, .bak 복구)·IPC·자동 업데이트·위젯별 창 |
| `src/preload.js` | 위젯별 API(`window.gt`, `meal`, `cal`, `roster`) + 테마·글꼴·투명도 자동 적용 |
| `src/auth.js`, `src/tasksApi.js` | Google OAuth(PKCE), Tasks API (net.fetch + 20초 제한) |
| `src/renderer/index.html·app.js·style.css` | 할 일 메인 창(작성·수정 팝업, 오른쪽 클릭 메뉴) |
| `src/renderer/settings.html·js·css` | **설정 창**(탭 3개: 기본·위젯별·고급, 아래 v1.22.0). 모든 위젯의 ⚙가 `window.gt.openSettings(위젯이름)`으로 같은 창을 열면 「위젯별」 탭에서 그 위젯이 선택된 채로 열림(탭은 항상 보임). main.js `openSettings(tab)`·`settingsSend()` |
| `src/renderer/setup.*`, `src/layout.js` | 처음 설치 안내 창 / 위젯 자동 정렬 계산(순수 함수) |
| `src/renderer/calendar.*`, `src/neisApi.js` | 캘린더(내 일정 + 나이스 학사일정), 일/주/월 보기 |
| `src/renderer/timetable.*`, `src/comcigan.js` | 컴시간 알리미 PC 데이터(`dat\tmp\*.kim`) 읽어 시간표 |
| `src/renderer/meal.*` | 나이스 급식 |
| `src/renderer/roster.*`, `src/xlsx.js` | 명렬표(이 PC에만 저장), 엑셀 양식 작성 |
| `src/desktopToggle.js`, `src/native/desktop.ps1` | 🖥 바탕화면·위젯 보기 단축키(Ctrl+Alt+W) |
| `src/messenger/collect.ps1`, `index.js` | 📨 아이좋아 메신저 쪽지 수집 → PC의 Claude Code/Codex가 분류 → Tasks 반영 |
| `src/renderer/fonts.css`, `theme-light.css`, `theme-dark.css` | 글꼴 10종, 라이트/다크(다크는 무채색) |
| `scripts/make-icon.js`, `scripts/check.js` | 아이콘 생성, 배포 전 점검 |
| `.github/workflows/release.yml`, `prune-releases.yml` | 태그 → 빌드·게시, 최신 10개 유지 |

## 완료된 기능 (요약)
- 할 일: 기한순 정렬(⇅)·D-day, 캐시로 즉시 표시, 보이는 동안 20초마다 동기화, 실패 시 자동 재시도
- 설정(별도 창, 탭식): 위젯 켜고 끄기(각 위젯 탭), 테마(시스템/라이트/다크), 글꼴(아래), 투명도(배경만), 항상 위, 자동 실행, 업데이트 확인(45초 제한, 결과·시각 표시)
- 캘린더: 일(작은 정사각형)/주(넓은 줄)/월(큰 달력) — **보기마다 창 크기 자동**, 사용자가 바꾼 크기 기억. 월간은 **모든 주에 일정 제목 표시**(⚙에서 "색 줄만"으로 전환 가능), 바쁜 주는 늘어나 전부 표시. 주는 월요일 시작
- 명렬표: 보기 전용, ✎에서 추가·수정·삭제, 붙여넣기, 엑셀 양식
- 📨 쪽지: 수집 → AI 자동 분류(평일 8~19시, 2시간, 새 쪽지 있을 때만) → Tasks. 목록: **`내가 할 일`(처리할 일, 제목 앞 `[영역]`) + 안내용 `연수`/`출결`/`담임·학급`/`수업·교과`/`공문`/`기타`(`[공지]`)**. Claude Code는 winget으로 바로 설치, Codex는 Store 페이지, 로그인 버튼, 컴시간 교사 선택 시 이번 주 시간표를 AI에 자동 반영
- 📨 분류 변경(2026-12-17, v1.12.0~1.13.0 배포): 분류된 쪽지는 **전부 `내가 할 일` 목록 하나**에 들어감(영역은 제목 앞 `[영역]`/`[공지]`로 구분, `listOf`는 항상 `내가 할 일`). 예전 영역별 목록(공문·기타 등)에 이미 들어간 새 규칙 항목은 다음 동기화 때 `내가 할 일`로 자동 이동(완료한 건 그대로). 프롬프트에 `relevance: chat`(인사·잡담·단순 답장 등 일반 대화) 추가 → `not_me`처럼 Tasks에 안 넣음(`isSkipped`). `LISTS`는 이동 대상 판별용이라 그대로 둠. v1.12.0 배포됨. 이후(v1.13.0 배포): 사용자 답변대로 `chat` 기준을 "짧은 답장·인사·안부·이모티콘만"으로 구체화하고, 업무 이야기라도 경조사·부고, 행사 후기·사진 공유, 영업·홍보, 주고받는 대화형 쪽지도 `chat`으로 제외(전체 공지·단순 안내·기한 지난 안내는 그대로 `mine`)(일방적 안내·요청만 `mine`). 같은 제목·기한의 반복 쪽지는 AI 프롬프트("중복"으로 제외) + `sync()`의 `seen` 중복 검사로 처음 것만 Tasks에 넣음.
- v1.14.0 배포(**v1.22.0에서 영역별 목록으로 되돌림, 아래 참고**): 새 목록(탭)을 만들지 않고 Google Tasks **기본 목록**(`@default`, "내 할 일 목록")에만 넣음 — `TODO_LIST='@default'`. 예전 `내가 할 일`·영역 목록의 새 규칙 항목은 다음 동기화 때 기본 목록으로 이동(빈 목록은 사용자가 직접 삭제). 설정 화면 컴시간 교사 고르기 드롭다운 펼친 목록에 다크/라이트 색 적용(`.msg-form select option`).
- 이름 "학교 위젯"·새 아이콘. 내부 productName은 `Google Tasks Widget` 유지(설정 폴더·자동 실행 보존용 — **바꾸지 말 것**)

## 사용자 PC의 별도 쪽지 정리 (위젯 밖)
- `C:\Users\EDUCOM\Documents\MessengerLog` — collect.ps1 + Paseo 예약(Claude 요약, Codex 상주 에이전트 `95da728d` 동기화). 규칙은 그 폴더의 `HANDOFF.md`.
- 2026-12-16 새 분류로 재분류 완료, 예전 목록(메신저 쪽지·들어야 할 연수·연수 안내·직접 입력) **삭제 완료**. `내가 할 일` 목록은 **유지**(사용자 결정).
- Paseo 예약은 **일시 정지 상태**. 위젯 📨 기능과 동시에 켜면 할 일이 두 번 들어감 → 둘 중 하나만.

## 남은 문제·미확인
- v1.10.2 업데이트 확인 버튼 수정 — **사용자가 아직 눌러서 확인 안 함**
- Claude Code winget 설치, Codex Store 링크(`ms-windows-store://pdp/?PFN=OpenAI.Codex_2p2nqsd0c76g0`), 로그인 버튼 — 미설치 PC에서 실제 시험 안 함
- 캘린더 새 배치는 가짜 데이터 미리보기로만 확인(실제 화면 미확인). Google 캘린더 연동은 v1.20.0에서 구현(실제 계정으로는 미확인, 아래 v1.20.0 참고)
- 다른 선생님 PC: Google 로그인 앱이 "확인되지 않은 앱" → 최대 100명, 경고 화면에서 고급 → 이동
- 위젯 📨 코드의 `OLD_LIST_AREA`/이동 규칙은 예전 목록이 남아 있는 다른 사용자 호환용 — 지우지 말 것

## 주의사항
- 공용 파일(`main.js`, `preload.js`, `index.html`/`app.js`, `theme-*.css`)은 **수정 직전에 다시 읽고 작은 Edit**로.
- 화면 스크립트에서 `$('id')`로 찾는 요소를 HTML에서 지우면 예전엔 스크립트 전체가 멈췄음(v1.6~1.9.1 빈 화면 버그). 지금은 `$()`가 빈 요소를 돌려주고 `scripts/check.js`가 잡지만, HTML 요소를 지울 때 JS도 함께 정리.
- 클래스 이름 충돌 주의(예: 캘린더 행에 `line`/`text` 클래스를 줬다가 막대 스타일이 행 전체에 적용된 적 있음 → `mode-line`/`mode-text` 사용).
- C: 드라이브 여유 공간이 적었던 적 있음(0.5GB). 저장 실패 시 파일이 잘리지 않았는지 `node scripts/check.js`로 확인.
- 학교망: HTTPS 검사 프록시가 있어 Node 기본 fetch 대신 Electron `net.fetch` 사용. winget msstore 소스는 인증서 오류.
- `.git/packed-refs.lock`이 남아 태그 작업이 실패하면, git 프로세스가 없는지 확인 후 0바이트 잠금 파일만 삭제.
  (며칠째 떠 있는 `git ... --no-optional-locks rev-parse --abbrev-ref HEAD` 프로세스는 다른 도구가 남긴 읽기 전용이라 잠금과 무관 — 그대로 둠. 2026-12-21 배포 때 12/16자 빈 잠금 파일을 지웠음)

## 2026-12-17 (v1.15.0 배포) 작업
- **글꼴 교체**: 기존 글꼴 삭제, 수트(기본)·나눔스퀘어 네오·본고딕(Noto Sans KR 가변)·Noto Serif KR(가변)·넥슨 Lv.2 고딕·그리운 몽토리체만 남김. `FONTS`(main.js)·`fonts.css`·`fonts/<폴더>`. 예전에 고른 글꼴은 수트로 돌아감.
  - (v1.16.0에서 희조이·프리젠테이션·강원교육새음체·온글잎 박다현체 추가 완료. 눈누 검색은 JS라 자동 검색 불가 — 새 글꼴은 사용자에게 눈누 페이지 링크(`noonnu.cc/font_page/숫자`)를 받아 HTML의 cdn.jsdelivr.net 주소로 내려받기. 눈누를 대량으로 긁지 말 것 — 차단됨)
- **설정 창**: 메인 창 안의 설정 화면 삭제 → `settings.*` 별도 창. 캘린더 ⚙ 메뉴에는 "전체 설정 열기" 추가. 준비: 급식·명렬표·시간표 제목줄에 ⚙ 추가.
- **할 일**: "+ 할 일 추가"·더블클릭 → 제목/내용/마감일 팝업(`taskModal`). 오른쪽 클릭 → 수정·완료·다른 목록으로 옮기기·삭제(`ctxMenu`, `moveTask`: 새 목록에 만든 뒤 원본 삭제, 하위 할 일은 일반 할 일로 옮겨짐).
- 확인 방법: 가짜 `window.gt` preload로 창 하나만 띄워 캡처·동작 호출 확인(실제 Google 연동·실제 화면은 미확인).

## v1.16.0 (2026-12-17)
- **글꼴 4개 추가** + 설정 글꼴 목록에서 각 글꼴로 미리보기(`option.style.fontFamily`, 아래 샘플 글도 해당 글꼴).
- **할 일 추가·수정 창 개편**: 제목·세부정보·시작일·마감일(+오늘/내일/다음 주)·목록·상위 할 일. Google Tasks API에는 **시작일 칸이 없어서** 세부정보 맨 앞에 `[시작일 YYYY-MM-DD]`로 저장하고 화면에서는 숨긴 뒤 "▶ 12/18 시작" 칩으로 표시(`splitNotes/joinNotes`). 시간·반복은 API가 지원하지 않아 불가. 상위(하위 할 일) 지정은 **새로 만들 때만**(`tasksApi.addTask`의 `parent` 쿼리), 수정에서는 목록 옮기기만 가능.
- **목록(상단 탭) 관리**: 제목줄 ⋯ → 새 목록·이름 바꾸기·삭제 (`list-add/rename/delete` IPC, `tasksApi.renameTaskList/deleteTaskList`). 기본 목록은 Google이 삭제를 거부함.
- **명렬표**: 명단 편집을 설정 > 명렬표 탭으로 이동(붙여넣기·엑셀 양식 포함), 명렬표 창은 보기 전용(✎ 삭제). 저장하면 `roster-changed`로 명렬표 창이 바로 갱신.
- **쪽지 정리**: `messenger.cleanOld(dir, 30)` — 수집 후 30일이 지났고 AI가 이미 분류한(summary·synced.json에 id가 있는) 쪽지만 `messages_*.txt`에서 삭제. 미분류 쪽지는 오래돼도 유지, 중복 수집 방지(`seen_hashes.txt`)는 그대로. 설정 > 쪽지에 자동 정리(하루 한 번, `settings.messenger.autoClean`)와 "지금 정리하기".
- **업데이트 안내 팝업**: 새 버전으로 처음 켜면 `src/changelog.json`의 해당 버전 항목을 `whatsnew.html`로 보여 줌(`settings.lastSeenVersion`). **배포할 때마다 changelog.json에 새 버전(`"x.y.z": ["…"]`) 항목을 추가할 것** — 없으면 팝업이 안 뜸. 설정 > 공통 > 업데이트의 "보기"로 다시 볼 수 있음.
- 미확인: 실제 Google 계정으로 목록 만들기/삭제·하위 할 일 생성·시작일 저장, 실제 설치본에서의 팝업(가짜 데이터 미리보기로만 확인).

## v1.17.0 (2026-12-17 배포)
- **글꼴별 글자 크기 보정**: `fonts.css`의 각 `@font-face`에 `size-adjust`(수트=100% 기준, 한글 폭·글자 높이를 Electron 캔버스로 재서 계산: 나눔스퀘어 네오 91, 본고딕 93, Noto Serif 88, 넥슨 96, 몽토리 106, 프리젠테이션 108, 강원교육새음체 140, 박다현체 133, 희조이 100). 새 글꼴을 넣을 때도 같은 방식으로 잰 뒤 값을 넣을 것.
- **할 일 추가·수정 팝업을 구글 할 일 모양으로**: 큰 밑줄 제목, 오른쪽 위 ✕, 날짜·시간 칩(숨은 date/time 입력의 `showPicker()`), 종일 체크, 설명, 목록(+새로 만들 때 상위 할 일), 저장 알약 버튼. 색은 `--m-*` 변수(style.css, 라이트는 theme-light.css). **마감 시간**은 API가 저장하지 않아 시작일처럼 세부정보 맨 앞 `[마감시간 HH:MM]` 줄로 저장(`splitNotes/joinNotes`), 목록에 "📅 12/24 16:30"으로 표시. **반복은 API가 지원하지 않아 뺌.**
- 배포할 때 `src/changelog.json`에 새 버전 항목 추가할 것.

## v1.18.0 (2026-12-17 배포)
- **글꼴 잘림·튀어나옴 수정**: `fonts.css`의 각 `@font-face`에 `ascent-override/descent-override/line-gap-override`를 글꼴별로 지정(한글·영문·숫자·g j p q y를 캔버스로 재서 글자가 줄 칸 안에 들어오게. 값 계산: C=(한글 윗높이-아랫깊이)/2, H=max(63, 윗높이-C+3, 아랫깊이+C+3), ascent=C+H, descent=H-C) + `html, body, input, select, button, textarea { line-height: 1.25 }`로 줄 높이를 모든 글꼴에서 같게(수트와 동일) → 칸 크기가 글꼴 때문에 변하지 않음. **새 글꼴을 넣을 때는 size-adjust와 함께 이 값도 재서 넣을 것.**
- **아이콘**: 검정 둥근 사각형 + 흰색 필기체 U + 밑줄 서명 획(`scripts/make-icon.js`, 무채색). 사용자와 질문으로 정함(필기체·검정+흰색·글자는 U만 크게).
- **"Made by 우라늄"**: 보이는 위젯 창 중 가장 넓은 창 하나의 오른쪽 아래에 옅게(`main.js updateCredit` 1.5초마다 계산, `preload.js showCredit`, IPC `credit`/`credit-me`). 설정 창·업데이트 팝업에는 안 나옴.

## v1.19.0 (2026-12-20 배포) — 내 시간표(직접 입력)
- 컴시간 알리미 없이도 시간표 사용: 설정 > 시간표 탭의 표(교시 1~10 × 월~금, 칸마다 "과목 학급", 첫 공백 앞이 과목·뒤가 학급)에 입력 → `settings.myTimetable {periods, cells[교시][요일]}` (main.js `myTt/myTimetableData/myTimetableText`, IPC `my-tt-get/my-tt-set`).
- 시간표 위젯: 선택 목록에 "직접 입력 > 내 시간표"(`my:me`) 추가, `tt-options`는 알리미가 없어도 오류 대신 `{teachers:[],classes:[],noComcigan:true}`를 돌려줌(`comciganOptions()`) — 알리미가 없고 고른 게 없으면 자동으로 내 시간표 선택. 매주 같은 시간표로 이번 주만 표시(주 이동 없음).
- 쪽지 AI 정보: 교사 고르기에 "✏ 내 시간표" 항상 표시(`ttTeacher==='my'`), `teacherTimetableText('my')`가 입력한 시간표를 글로 변환. 저장하면 선택돼 있을 때 시간표 글도 갱신.
- 배포 때 changelog.json의 "1.19.0" 항목은 이미 써 둠(버전을 minor로 올릴 때 그대로 사용). 미확인: 실제 설치본에서 알리미가 없는 PC 동작.

## v1.20.0 (2026-12-21 배포 — Release Run 30 성공, 설치 파일·latest.yml 확인)
사용자 요청: 추천 6개 중 4번(명렬표 랜덤 뽑기·모둠) 빼고 전부. 1번은 "요일마다 수업 시간이 다를 수 있음".
- **수업 시간·수업 알림**: `settings.bell` (`src/bell.js` normBell): days[월..금][교시 0..9]='HH:MM', len[요일]=수업 분, notify, lead(분 전), source(''=자동|'my'|'teacher:번호'). 설정 > 시간표: 표 입력(「1:20」→13:20 오후 처리), ⚡자동 채우기(1교시·수업·쉬는 시간·점심), 월요일 복사, 잘못된/거꾸로 된 칸은 빨강. 시간표 위젯: 지금 교시 테두리·다음 교시 점선 + 아래 한 줄(`#nowLine`). IPC `tt-bell`/`tt-bell-get`/`tt-bell-set`.
- **알림**: `src/notifier.js`(Windows 알림, 실패하면 `renderer/notice.*` 팝업 12초) + `src/reminders.js`(20초마다). 수업: 빈 시간·주말·나이스 휴업일/공휴일(방학 포함)·이번 주가 아닌 시간표는 건너뜀. 할 일: 아침 요약(morningAt 뒤 하루 1회, 지난 기한 포함) + `[마감시간]` 있는 할 일은 lead분 전. 모든 목록을 20분마다 받고, 할 일 창이 `tasks-seen`으로 최신 목록을 보냄. `settings.notifySent`로 하루 중복 방지. 설정 > 공통 「🔔 알림 시험」.
- **앱 ID**: `app.setAppUserModelId('com.paseo.googletaskswidget')` (= package.json build.appId = 시작 메뉴 바로 가기 AppID, `Get-StartApps`로 확인). 예전 값 'GoogleTasksWidget'이면 Windows 알림이 안 뜸 — 바꾸지 말 것.
- **백업**: `src/backup.js` + 설정 > 공통. 설정·명렬표·내 일정 JSON 하나(로그인·쪽지·이 PC 기록·구글에서 가져온 일정 제외, 일정의 구글 연결 정보도 뗌). 불러오면 `userData\백업-불러오기-전.json`에 이전 상태 저장 → 다시 시작.
- **D-day**: 캘린더 위 `#ddayBar`(누르면 그날로). 내 일정 「D-day로 보기」(dday) + 학사일정 자동(`DDAY_RE`: 방학·개학·졸업·종업·고사·시험·수학여행·수련회·체육대회·축제·현장체험·입학, 같은 종류는 가장 가까운 하나, 92일 안), 최대 3개(좁은 창 2개). `settings.calendar.dday/ddayAuto`. 학사일정은 이번 달부터 석 달 치를 미리 받음.
- **구글 캘린더 연동**: `src/gcalApi.js` + `src/gcalSync.js`(순수 함수, 규칙은 파일 머리말: 양방향, 나중에 고친 쪽 우선, 기간 -31~+190일, 처음 연결 때 같은 제목·날짜·시간은 짝지어 중복 방지, 구글이 거절한 일정은 되돌리거나 gSkip). 기본 캘린더만. 5분마다 + 일정 고친 뒤 3초 + 캘린더 창 포커스(1분 제한). `auth.login({calendar})`: 캘린더 권한(calendar.events)은 연결할 때만, `include_granted_scopes`, 허락한 권한은 `userData\token-scope.txt`(`auth.hasScope`). 일정에 `time{start,end}`(편집기 「하루 종일」 해제) 추가. 연결 끊기 = 구글에서 온 일정만 위젯에서 빼고 나머지는 연결 정보만 뗌.
  - **Google Cloud 콘솔에서 "Google Calendar API" 사용 설정이 필요**(안 하면 설정·캘린더에 "Calendar API가 꺼져 있어요"). 다른 선생님은 "확인되지 않은 앱" → 고급 → 이동, 캘린더 항목 체크.
- 고친 버그: `myTt()`의 `/s+/`(영문 s가 공백으로 바뀜) → `/\s+/`. 캘린더 편집기 바깥 클릭 핸들러가 false를 돌려줘 안쪽 체크박스가 안 눌리던 문제(onclick에서 값을 돌려주지 말 것).
- `scripts/check.js`가 settings·notice·whatsnew 화면 ID도 검사.
- 확인한 것: 동기화 규칙 11가지(가짜 Google API), 알림 시각 계산, main.js를 가짜 electron으로 불러 새 IPC·백업 왕복 점검, 화면 미리보기(시간표·캘린더 월/주/일·편집기·설정 탭·팝업, 라이트/다크). **미확인**: 실제 구글 계정으로 캘린더 연동, 실제 Windows 알림 표시, 설치본에서의 동작.
- **사용자에게 안내한 남은 일 (결과 아직 모름)**: ① ⚙ → 공통 → 업데이트 확인으로 v1.20.0 받기 ② 「🔔 알림 시험」으로 Windows 알림이 뜨는지 ③ Google Cloud 콘솔에서 Calendar API 「사용」(위젯 프로젝트 소유 계정으로) ④ ⚙ → 캘린더 → 구글 캘린더 연결(캘린더 항목 체크). 문제가 있으면 화면 문구를 알려 달라고 함.

## 취소한 작업
- 2026-12-21 「AI 사용량 한눈에 보기」(Codex·Claude Code·Gemini) 위젯을 만들었다가 사용자 요청으로 **취소·되돌림**(배포 안 함). 다시 하자고 하면 커밋 d9e21c1(`src/aiUsage.js`, `src/renderer/usage.*`)을 참고 — Codex는 `~/.codex/sessions` 기록에 공식 한도 %가 있고, Claude Code는 토큰만(한도 % 없음), Gemini는 PC 기록 없음.

## 🖥 바탕화면·위젯 보기 단축키 (v1.21.0, 2026-12-22 배포 — Release Run 31 성공, 설치 파일·latest.yml 확인)
- `Ctrl+Alt+W`(이미 쓰이면 `Ctrl+Alt+Shift+W`, `globalShortcut`): 한 번 누르면 다른 프로그램 창을 모두 최소화 → 바탕화면 + 위젯만, 다시 누르면 그 창들을 원래 순서대로 되살리고 보던 창을 앞으로. 트레이 메뉴 「🖥 바탕화면·위젯 보기」.
- `src/desktopToggle.js`가 `src/native/desktop.ps1`(PowerShell + Windows API, asarUnpack에 추가)을 켜 둔 채 stdin으로 `hide <위젯 PID>`/`show`/`list`를 보냄(앱 시작 5초 뒤 미리 띄움 — 준비 약 0.9초, 이후 최소화 약 0.05초·복원 약 0.15초). 대상: 보이는·최소화 안 된·제목 있는 일반 창(도구 창, 딸린 대화상자, 숨겨진 UWP 창, 작업 표시줄·바탕화면 제외). **위젯 프로세스 PID의 창은 제외**(Electron 창의 소유 PID = main PID 확인함).
- 위젯 창 5종(할 일·시간표·급식·명렬표·캘린더)에 `minimizable: false` → Win+M·작업 표시줄 「바탕 화면 보기」 등에도 남음.
- 확인: 대상 창 찾기(이 PC 9개), 시험용 메모장만 대상으로 최소화·복원, 소유 PID 확인, `scripts/check.js` 통과. **미확인**: 설치본에서 실제 단축키 누르기, 여러 모니터.

## v1.22.0 (2026-12-22 배포 — Release Run 32 성공, 설치 파일·latest.yml 확인. 사용자 PC는 업데이트 안 함)
HANDOFF의 "다음 작업"은 「4가지」라고 했지만 실제로는 3가지만 적혀 있었음(사용자에게 알림). 3가지 + 작업 중 사용자가 추가로 알려 준 쪽지 문제 2가지를 처리.
- **설정 창 단순화**: 탭 7개 → 3개. 기본(위젯 켜기/끄기 스위치 4개·테마·글꼴·🧩자동 정렬 버튼, 「더 보기」에 투명도·항상 위·자동 실행) / 위젯별(칩으로 할 일·시간표·급식·캘린더·명렬표·쪽지 선택, 큰 설정은 「더 보기」로 접음) / 고급(업데이트·알림 시험·백업·처음 설치 안내 다시 보기). 위젯 ⚙는 `openSettings('timetable')`처럼 위젯 이름으로 열어 위젯별 탭의 그 위젯으로 이동. (처음엔 "그 위젯 설정만" 보이는 전용 모드로 v1.22.0에 배포했으나 사용자가 전체 설정이 바로 열리는 쪽을 원해 **v1.22.1(2026-12-22 배포 — Release Run 33 성공, 설치 파일·latest.yml 확인)에서 제거**하고, 위젯별 패널에 이름·설명 머리말과 구역별 제목을 붙이고 시간표의 큰 「더 보기」를 기능별로 나누고 캘린더는 접기 없이 모두 보이게 정리). `common`은 `basic`의 옛 이름으로 계속 받음. 위젯 켜기 체크박스(optMeal 등)는 기본 탭으로 옮겼고 ID는 그대로.
- **처음 설치 안내**: `settings.setupDone`. 설정 파일이 없을 때(새 설치)만 켠 뒤 1.5초에 `setup.html`(① 학교 ② Google 로그인 ③ 쓸 위젯) — 이때는 업데이트 안내 팝업 대신. **설정 파일이 이미 있으면(예전 사용자) `setupDone`을 true로 간주**(loadSettings). 끝내기/중간에 닫기 모두 다시 안 뜸, 설정 > 고급 > 「다시 보기」(`show-setup`). 새로 켠 위젯이 있으면 2초 뒤 자동 정렬. 백업에는 `setupDone`을 넣지 않고, 불러오면 true.
- **위젯 자동 정렬**: `layout.arrange`(오른쪽 위부터 왼쪽으로, 줄이 차면 다음 줄, 크기 유지, 기본 모니터 작업 영역) → `main.js arrangeWidgets()`(보이는 위젯만: 할 일→캘린더→시간표→급식→명렬표 순, 위치 저장). 설정 > 기본 버튼, 트레이 「🧩 위젯 자동 정렬」, IPC `arrange-widgets`. 화면보다 많으면 일부가 겹치고 `overflow`로 안내.
- **쪽지 중복 메모 수정**: 원인 = 쪽지를 다시 열면 공백·빈 줄 수만 달라 `collect.ps1`의 원문 해시가 달라져 새 쪽지로 수집됨(이 PC에서 8건 확인) + 중복 방지가 같은 실행 안의 같은 제목만 막았음. 고침: ① `collect.ps1` — 공백을 뺀 해시(`n-…`)로도 비교, 시작할 때 기존 `messages_*.txt`도 같은 방식으로 기록(새 쪽지 id는 이 해시에서 만듦) ② `sync()` — 공백 뺀 본문 지문(`fp`)과 제목·기한 키(`key`, [말머리]·기호 무시)를 synced.json에 **계속 저장**해 다음 실행에도 중복을 막음. 중복은 `synced[id]={dup:원본id}`로 기록(할 일 안 만듦). ③ 프롬프트에 "다시 열어 본 쪽지" 안내.
- **쪽지를 영역별 목록으로**(v1.14.0의 "기본 목록 한 곳"을 되돌림): `listOf` = 영역 → 담임·학급 / 수업·교과 / 출결 / 연수 / 공문 / 기타. AI가 `기타`로 둔 것은 `refineArea`가 제목·내용 낱말로 한 번 더 나눔(연수→출결→담임→수업→공문 순). 제목 말머리는 안내용만 `[공지]`(영역 목록 안이라 `[영역]` 말머리는 뺌), AI가 멋대로 붙인 `[생기부]` 같은 짧은 말머리는 제거. 이동 규칙: `rule` 3 = 영역별 목록. 기본 목록(@default)·`내가 할 일`·영역 목록의 rule 2/3 항목은 영역이 다르면 옮김, rule 2 항목은 제목도 새 형식으로 고침(완료한 건 그대로, 더 예전 규칙은 그대로 둠). 프롬프트의 영역 설명도 "area가 곧 목록"으로 바꿈.
- 확인한 것: 이 PC의 실제 쪽지 폴더를 임시 복사 + 가짜 Tasks API로 시험(최근 4주 항목 200건 → 77건 이동·86건 제목 정리·가짜 API엔 일부 목록만 있어 새 목록 3개, 두 번째 동기화는 변화 없음), 중복 시험(공백만 다른 재열람·제목만 같은 반복 모두 차단, 새 쪽지는 알맞은 목록), PowerShell 정규화 해시, 가짜 electron으로 main.js 불러 새 IPC(처음 설치 시 안내 창이 뜨고 예전 사용자는 안 뜸, 정렬 겹침 없음, 완료 시 저장), 화면 미리보기(기본·위젯 ⚙ 모드·위젯별·고급 다크·처음 설정 1·3단계). `node scripts/check.js` 통과(setup 화면도 검사).
- **미확인**: 실제 Google Tasks에서 영역 목록 이동(처음 동기화 때 API 호출이 많아 1~2분 걸릴 수 있음, 완료한 할 일은 안 옮겨짐), 설치본에서의 처음 설정 창·정렬, 실제 메신저에서 다시 열기. 위젯 쪽지 코드(`OLD_LIST_AREA`)는 그대로 둠.
- 사용자에게 알릴 것: 사용자의 Google Tasks에는 영역 목록(공문·기타·수업·교과·연수·출결·담임·학급)이 이미 있음(화면 확인) — 없는 목록만 새로 만듦. `내 할 일 목록`(기본)에 있던 쪽지 할 일은 영역 목록으로 옮겨져 비게 됨.

## v1.22.2 (2026-12-22 배포 — Release Run 34 성공, 설치 파일·latest.yml 확인) — 쪽지 할 일 세부 내용(notes) 정리
- 사용자 요청: 정리된 예(보낸이 + `- ` 짧은 항목)처럼 깔끔하게, 긴 문장·`원문:` 덤프는 읽기 어려움. 프롬프트에 「notes 작성 규칙」(첫 줄 보낸이, 항목 최대 6개 60자 안팎, 마지막 `할 일:`, 원문 금지) 추가 + `messenger/index.js cleanNotes()`가 AI가 어겨도 같은 모양으로 정리(`원문:` 이하 삭제, 문장 단위로 `- ` 항목, 최대 9줄·110자). `보낸이/할 일/첨부…:` 라벨 줄은 그대로.
- `synced.json` `rule` 4 = 이 형식. rule 2·3(예전) 항목은 다음 동기화 때 제목·세부 내용이 실제로 다를 때만 한 번 고침(완료한 건 그대로).
- 확인: cleanNotes 단위 시험(원문 제거·이미 정리된 형식은 그대로), 가짜 API 동기화(두 번째는 변화 없음). **미확인**: 실제 Google Tasks에서 정리된 모양, AI가 새 규칙대로 쓰는지.

## v1.22.3 작업 (2026-12-23, **코드 완료·미커밋·미배포** — changelog "1.22.3" 이미 씀, 배포는 patch)
- 사용자가 걱정 항목 수정 요청 → ① 예전 항목(rule 2·3)을 새 모양으로 바꿀 때 사용자가 직접 고친 메모·제목은 유지(메모는 AI 원문 그대로일 때만, 제목은 위젯 [말머리]가 남아 있을 때만 바꿈, 목록 이동 때도 고친 메모는 새 할 일로 가져감) ② 제목·기한 같은 중복 판정은 본문 유사도(3글자 조각 Jaccard, 기한 있으면 0.5·없으면 0.8)까지 확인, 본문이 없으면 기한 있을 때만 제목·기한으로 판단 ③ REFINE을 좁힘(연수(?!원), 학급·교과·시간표 등 흔한 말 제외, 제목+내용 첫 60자만).
- 새 자동 시험 `scripts/test-messenger.js`(가상 쪽지·가짜 Tasks, 10항목)를 `scripts/check.js`가 실행 — 실패하면 배포 중단.
- cleanNotes: 「보낸이:」 같은 머리말 줄에 문장이 이어 있으면 첫 문장만 머리말, 나머지는 `- ` 항목.
- 남은 위험: 반마다 보낸 같은 제목·거의 같은 본문(반 이름만 다름) 쪽지는 중복으로 걸러질 수 있음(구분 불가). README는 아직 예전 설명(쪽지 목록 4개 이름, 글꼴 10종 목록, 설정 설명) — 갱신 필요.

## Google 로그인 "확인되지 않은 앱"·100명 제한 (2026-12-23 조사, 근거: Google 지원 문서)
- 앱이 **민감한 범위**(Tasks `auth/tasks`, Calendar `calendar.events` — 정확한 분류는 Cloud 콘솔 Data Access 화면에서 확인)를 요청하는데 **인증(verification)을 안 받아서** 경고가 뜨고 **새 사용자 100명 상한**(프로젝트 수명 전체, 초기화 불가)이 걸림. 인증을 통과해야 둘 다 사라짐. 100명이 차면 새 사용자는 로그인이 막힘.
- 인증에 필요한 것: 내가 소유·인증한 **도메인**의 홈페이지(github.io는 소유 인증 불가), 개인정보처리방침, 승인된 도메인 등록, 범위별 사용 사유, **시연 영상**(YouTube 일부 공개), 앱 게시 상태. 심사 약 10영업일. 크레딧 결제로는 해결 안 됨(도메인 구입에만 Cloud Domains 사용 가능).
- 내부(Internal) 앱은 같은 조직 계정만 가능 — 사용자는 학교 계정을 쓰지 않아 해당 없음.
- 테스트 상태 앱은 7일마다 로그인 만료 + 테스트 사용자 수동 등록 → "앱 게시(In production)" 상태여야 함.

## Google 앱 인증 준비 — **사용자 결정(2026-12-23): 사용자가 100명 가까이 될 때 진행. 그때까지는 현재 방식(경고 → 고급 → 이동) 유지**
- 100명 근처(Cloud 콘솔 > Google Auth Platform > 대상(Audience)의 사용자 수)가 되면 사용자가 알려 주기로 함 — 심사가 약 10영업일이라 여유 있게 시작할 것.
- 만들어 둔 것: `docs/index.html`(홈페이지, 한/영), `docs/privacy.html`(개인정보처리방침, 한/영, Limited Use 문구) — **문의 이메일 자리(`[여기에 문의 이메일을 …]`)는 사용자가 채워야 함**. `docs/`는 설치 파일에 안 들어감. 시연 영상 촬영 대본은 사용자 바탕화면 `시연영상_촬영대본.md`(저장소에는 없음). 에이전트는 실제 로그인·동의 화면을 대신 녹화할 수 없음(가짜 합성은 심사 위반).
- 사용자가 할 일: ① 도메인 구입 ② GitHub Pages(`main` `/docs`) + Custom domain ③ Search Console 도메인 인증 ④ Cloud 콘솔 앱 이름·로고·홈페이지·방침·승인된 도메인·범위 등록 → 브랜드 인증 → 데이터 액세스 인증 제출(범위별 사유 + 시연 영상).
- 방침의 사실 근거(코드 확인): 접속처는 Google API(tasks·calendar·oauth2), 나이스 오픈API, GitHub(업데이트)뿐; 토큰은 `safeStorage` 암호화; 개발자 서버·분석 없음; 쪽지 기능은 기본 꺼짐이며 사용자가 설치한 Claude Code/Codex가 PC에서 분류. **이 사실이 바뀌면(새 외부 통신·새 범위) 방침도 고칠 것.**

## 환경 주의 (2026-12-23)
- C:·G: 여유 공간이 300~500MB까지 줄어든 적 있음 → **파일 쓰기가 ENOSPC로 실패하면 파일이 0바이트로 잘림**(HANDOFF.md가 한 번 잘려 git 커밋본으로 복구함). 큰 임시 폴더(미리보기용 `src/renderer` 복사본은 글꼴 때문에 약 24MB)는 쓰고 바로 지울 것. 쓰기 전에 `Get-PSDrive C` 여유 확인, 실패 후에는 `wc -c`로 잘림 여부 확인. 이때 git이 남긴 0바이트 `.git/index.lock`도 지워야 함.

## v1.23.0 작업 (2026-12-23, **코드 완료·미커밋·미배포** — v1.22.3 내용(쪽지 수정)도 이 버전에 합침, changelog "1.23.0"에 이미 씀, 배포는 minor)
- 사용자 요청: 「구글 로그인 없이 컴퓨터에서 똑같이 쓸 수 있는 할 일 + 쪽지 정리」 → **이 PC에만 저장하는 로컬 모드**. `settings.taskSource`('google'|'local', 기본 google).
- `src/localTasks.js`: tasksApi.js와 같은 함수·같은 모양(Google Tasks 리소스: id,title,notes,due,status,completed,parent,position,updated) — 저장은 `userData\local-tasks.json`(writeJsonSafe). main.js의 `api`는 Proxy라 `taskSource`에 따라 localApi/googleApi로 위임, 로그인 판단은 `tasksReady()`(local이면 항상 true) — 알림(reminders)·쪽지 동기화(`syncMessenger`)·status IPC가 사용. gcal(구글 캘린더 연동)은 계속 `auth.isLoggedIn()`(Google 전용).
- 쪽지 정리: `messenger.sync(dir, api, {syncedName})` — Google은 `synced.json`, 로컬은 `synced-local.json`(저장 위치를 바꿔도 새 곳에 처음부터 정리). `cleanOld`는 두 기록 모두 확인. `'@default'`는 로컬에서도 기본 목록 별칭.
- 화면: 할 일 위젯 로그인 화면·설정 필요 화면에 「로그인 없이 이 PC에만 저장해서 쓰기」(`btnLocal`, `btnLocalSetup`), 설정 > 위젯별 > 할 일에 「할 일 저장 위치」(`taskSourceSeg`), 처음 설치 안내 2단계가 「할 일을 어디에 저장할까요?」(Google 로그인 / 로그인 없이). IPC `set-task-source`(→ `auth-changed` 방송, `settings.listId`=null). app.js는 저장 위치가 바뀌면 localStorage 캐시를 버림(`tasksSource`). 백업에 `localTasks` 포함(불러오면 파일에 씀).
- 새 자동 시험 `scripts/test-local-tasks.js`(7항목, 쪽지 정리를 로컬 저장소에 실제로 돌려 봄)를 `check.js`가 실행. 가짜 electron으로 main.js IPC도 확인(전환·추가·완료·파일 저장).
- **미확인**: 화면 모습(로그인 없이 버튼·설정 칩·처음 설정 2단계)은 코드·ID 점검만 하고 미리보기 캡처는 안 함, 설치본에서의 실제 동작. **두 저장소 사이 할 일 옮기기(가져오기/내보내기)는 없음**(설명에 "따로 보관"이라고 적어 둠).
- **인증과의 관계**: 로컬 모드는 Google을 전혀 쓰지 않으므로 로그인 경고·100명 제한과 무관. 단, 구글 캘린더 연동을 켜면 그 부분만 Google 권한 필요. 다만 앱 기본값은 아직 google이고 로그인 화면에서 사용자가 로컬을 고르는 방식.

### 쪽지 수집 — 창 종류 조사 (2026-12-23, v1.23.0에 포함)
- 수집된 257건의 창 이름: `통합메시지함` 100 · `쪽지 보내기`(작성창) 150 · `쪽지 받기`/`중요쪽지 받기` 7. 즉 절반 이상이 **내가 쓰는 작성창**이었고, 글을 쓰는 동안 같은 글이 여러 번 저장돼 중복(공백만 다른 묶음 8건 모두 작성창끼리)의 주원인이었음.
- 고침: `collect.ps1`이 창 이름에 `통합메시지함` 또는 `쪽지 받기`가 있는 창만 모음(작성창 제외, 채팅·검색 창 등 모르는 창도 제외). 프롬프트에 「창이름 [쪽지 보내기]는 항상 chat(내가 쓴 글)」 추가 — 이미 모인 작성창 기록 처리용.
- **미확인/받은 쪽지함 구별은 못 함**: 통합메시지함의 내용 창(IE_Server)은 `about:blank`라 폴더 이름이 없고, UI Automation으로는 탭 이름(`쪽지함`,`받은쪽지`)만 읽히며 선택 상태는 안 읽힘(Delphi 사용자 지정 컨트롤: TcxPageControl/TOnUniTntTreeview/TOnUniChatView). 사용자가 「미확인 쪽지함이 비어 있어 아직 시험 못 함」 → 새 쪽지가 올 때 미확인 쪽지함에서 눌러 볼 때와 받은 쪽지함에서 눌러 볼 때의 차이를 다시 비교하기로 함. 후보: 통합메시지함 하위 컨트롤(TOnUniChatView 등)의 창 클래스/텍스트 차이, 창 제목 변화.
- 조사용 스크립트는 임시 폴더에만 있음(저장소에 없음).

### v1.23.0에 추가 (2026-12-28 요청)
- **목록(탭)별 개수 동그라미 숫자**: 할 일 위젯 제목줄 아래 `#listTabs` 칩 줄(목록이 2개 이상일 때만), 칩 오른쪽에 남은 할 일 수 배지(`.badge`, 기한 지난 것이 있으면 빨강 `.late`, 99 넘으면 `99+`). 지금 보는 목록은 화면의 할 일에서 바로 세고(추가·완료하면 즉시 반영, `render()` 끝에서 `renderListTabs()`), 다른 목록은 IPC `list-counts`(main.js — 목록마다 `api.listTasks` 후 `{n, late}`)를 1분에 한 번(`refreshCounts`, 수동 새로고침은 즉시) 받음. 칩을 누르면 `switchList(id)`(예전 `listSelect.onchange` 로직을 함수로 뺌), 제목줄의 목록 선택 상자는 그대로 둠. 휠로 옆으로 넘김, 다시 그려도 넘긴 자리 유지.
- **한 주의 시작 요일**: `settings.calendar.weekStart`('mon' 기본 | 'sun'). `calendar.js weekStart()`가 설정에 따라 계산, `renderWeekdays()`가 요일 머리줄(`.weekdays` 두 곳)을 다시 그림, 월간·주간 모두 적용. 바꾸는 곳: 설정 > 위젯별 > 캘린더 > 「한 주의 시작」(`calWeekSeg`), 캘린더 ⚙ 메뉴 「한 주를 일요일부터 시작」(`optWeekSun`). `cal-set-setting`이 `weekStart`를 받고 캘린더·설정 창에 `cal-settings-changed` 방송.
- 확인: 가상 데이터 미리보기(다크·라이트 탭 줄, 일요일 시작 월간), `node scripts/check.js` 통과. **미확인**: 실제 Google Tasks 목록이 많을 때 `list-counts` 호출 부담(목록 수만큼 API 호출, 1분 간격), 설치본에서의 모습. 타임테이블 등 다른 위젯은 월요일 기준 그대로.
