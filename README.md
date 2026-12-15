# Google Tasks 데스크톱 위젯

바탕화면에 띄워 두고 Google Tasks의 할 일을 보고, 추가하고, 완료 처리하는 Windows 위젯입니다.

## 기능
- Google 계정 OAuth 로그인 (토큰은 Windows 암호화 저장소로 암호화하여 PC에만 저장)
- 목록(Task list) 전환, 할 일 추가(마감일 선택), 완료/완료 취소, 제목 수정(더블클릭), 삭제
- 하위 작업 들여쓰기 표시, 마감일 표시(오늘/지남 색상 구분)
- 완료된 할 일 보기 / 숨기기
- 1분마다 자동 동기화 + 창 포커스 시 동기화
- 테두리 없는 반투명 창, 드래그 이동/크기 조절, 위치 기억
- **📅 시간표 창** (컴시간 알리미 연동): 이 PC의 컴시간 알리미 데이터를 읽어 교사/학급 주간 시간표를 작은 창으로 표시. 여러 개 띄우기·닫기 가능, 알리미가 새 시간표를 받으면 자동 갱신
- **🍱 급식 창** (NEIS Open API, 로그인·인증키 불필요): 학교 검색 후 선택, 오늘 급식(조식/중식/석식 탭), ◀ ▶·←/→로 날짜 이동, 칼로리·영양·원산지, 알레르기 번호 표시. 상단 🍱 버튼이나 트레이 메뉴로 열고 닫기
- 트레이 아이콘: 보이기/숨기기, 시간표·급식 창, 항상 위에, 투명도, **Windows 시작 시 자동 실행**, 로그아웃, 종료

## 0. 다른 PC에 설치하기 (가장 쉬운 방법)

1. https://github.com/qkrrudals0623-ui/google-tasks-widget/releases/latest 에서
   `GoogleTasksWidget-Setup-x.x.x.exe` 다운로드 → 실행
2. "Windows의 PC 보호" 경고가 뜨면 **추가 정보 → 실행**
3. 위젯에서 **Google로 로그인**

설치 버전은 켤 때와 6시간마다 새 버전을 확인해 자동으로 내려받고,
위젯 하단 / 트레이 메뉴의 **🔄 지금 업데이트**를 누르거나 다음 종료 시 설치됩니다.

## 새 버전 배포하기 (개발 PC)

코드를 고친 뒤 PowerShell에서:
```powershell
.\release.ps1          # 1.0.0 → 1.0.1
```
GitHub Actions가 약 5분 뒤 설치 파일을 Releases에 올리고, 설치된 위젯들이 자동 업데이트됩니다.
(`credentials.json` 내용은 GitHub 저장소 Secret `CREDENTIALS_JSON`에 등록되어 있어야 합니다.)

## 1. Google Cloud 설정 (최초 1회, 약 5분)

1. https://console.cloud.google.com/ 접속 → 상단에서 **새 프로젝트** 생성 (예: `tasks-widget`)
2. **API 및 서비스 → 라이브러리** → `Google Tasks API` 검색 → **사용 설정**
3. **API 및 서비스 → OAuth 동의 화면** (Google Auth Platform)
   - 사용자 유형: **외부(External)**
   - 앱 이름, 사용자 지원 이메일, 개발자 연락처에 본인 이메일 입력
   - **대상(Audience) → 테스트 사용자**에 본인 Gmail 주소 추가
4. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**
   - 애플리케이션 유형: **데스크톱 앱**
   - 생성 후 **JSON 다운로드**
5. 다운로드한 파일 이름을 `credentials.json`으로 바꿔 **이 폴더**(package.json과 같은 위치)에 넣습니다.

> ⚠ 앱이 "테스트" 상태이면 Google 정책상 **7일마다 로그인이 만료**됩니다.
> 계속 쓰려면 OAuth 동의 화면 → **앱 게시(In production)** 로 바꾸세요. 본인만 쓰는 용도라 심사는 필요 없고,
> 로그인 시 "확인되지 않은 앱" 경고가 나오면 **고급 → (앱 이름)(으)로 이동**을 누르면 됩니다.

## 2. 실행

```powershell
npm install      # 최초 1회
npm start
```

또는 `실행.vbs`를 더블클릭하면 콘솔 창 없이 실행됩니다.

처음 실행하면 **Google로 로그인** 버튼 → 브라우저에서 로그인/허용 → 위젯에 할 일이 나타납니다.

## 3. 사용법
| 동작 | 방법 |
|---|---|
| 창 이동 | 상단 파란 막대 드래그 |
| 크기 조절 | 창 가장자리 드래그 |
| 할 일 추가 | 입력칸에 쓰고 Enter (마감일은 옆 날짜칸) |
| 완료 | 동그라미 클릭 |
| 제목 수정 | 제목 더블클릭 → Enter |
| 삭제 | 항목에 마우스 올리고 ✕ |
| 숨기기/다시 열기 | `—` 버튼 / 트레이 아이콘 클릭 |
| 자동 실행, 투명도, 항상 위 | 트레이 아이콘 우클릭 |

## 파일 구조
```
src/main.js        창·트레이·설정·IPC
src/auth.js        OAuth (loopback + PKCE), 토큰 저장
src/tasksApi.js    Google Tasks REST API
src/preload.js     렌더러에 노출할 API
src/renderer/      위젯 UI (HTML/CSS/JS)
```
설정과 토큰은 `%APPDATA%\google-tasks-widget\`에 저장됩니다.
