// 📨 메신저 쪽지 → Google Tasks
//   1) 수집: collect.ps1 (아이좋아 메신저에서 열어 본 쪽지 → messages_YYYYMM.txt)  — 원하는 사람만 켬
//   2) 분류: PC의 Claude Code / Codex가 프롬프트대로 summary\YYYY-Www.json 작성 (area·action_required)
//   3) 전송: 위젯이 summary JSON을 읽어 Google Tasks에 반영 (synced.json으로 중복 방지)
// 쪽지 내용은 이 PC 폴더와 사용자의 Google Tasks 외에는 보내지 않는다. (AI 도구는 사용자가 직접 선택·실행)
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// v1.14.0~1.21.x는 모든 쪽지를 기본 목록('@default' = 내 할 일 목록) 한 곳에 넣었다. 이제는 영역별 목록으로 나눠 넣고,
// 기본 목록에 있던 예전 항목은 sync()가 영역 목록으로 옮긴다. ('@default'는 API가 기본 목록을 가리키는 이름)
const TODO_LIST = '@default';
const AREA_LIST = {
  '담임': '담임·학급',
  '수업': '수업·교과',
  '출결': '출결',
  '연수·필수': '연수',
  '연수·신청': '연수',
  '공문': '공문',
  '기타': '기타',
};
const LISTS = ['담임·학급', '수업·교과', '출결', '연수', '공문', '기타']; // 지금 쓰는 영역별 목록
// 예전 규칙으로 들어간 항목이 있을 수 있는 목록 (여기에 있는 새 규칙 항목은 알맞은 영역 목록으로 옮김)
const MOVABLE_LISTS = [...LISTS, '내가 할 일', TODO_LIST];
const DEFAULT_LIST = '기타';
// 예전 규칙의 목록 → 영역 (예전 형식 summary JSON 호환). 예전 목록에 이미 들어간 할 일은 옮기지 않는다.
const OLD_LIST_AREA = { '메신저 쪽지': '기타', '들어야 할 연수': '연수·필수', '연수 안내': '연수·신청', '공문': '공문' };

// AI가 '기타'로 둔(또는 영역을 안 쓴) 쪽지는 제목·내용의 낱말로 한 번 더 나눈다. 우선순위는 프롬프트와 같음: 연수 → 출결 → 담임 → 수업 → 공문
// 낱말이 분명한 것만 (장소 이름 「…연수원」, 「학급」처럼 흔한 말은 제외). 제목과 내용 첫머리만 본다.
const REFINE = [
  ['연수·신청', /연수(?!원)/],
  ['출결', /출결|결석|지각|조퇴|체험\s*학습|출석\s*인정|질병\s*결/],
  ['담임', /생활기록부|생기부|학생부|담임|학부모|진학|가정통신/],
  ['수업', /수업|수행\s*평가|지필\s*평가|보강|교환\s*수업|시간표\s*변경/],
  ['공문', /공문|문서\s*번호/],
];
function refineArea(it) {
  const text = String(it.title || '') + ' ' + String(it.notes || '').slice(0, 60);
  for (const [area, re] of REFINE) if (re.test(text)) return area;
  return '기타';
}
const areaOf = (it) => {
  const a = AREA_LIST[it.area] ? it.area : OLD_LIST_AREA[it.list] || '기타';
  return a === '기타' ? refineArea(it) : a;
};
const isTodo = (it) => it.action_required !== false;
// 분류된 쪽지는 영역별 목록(담임·학급, 수업·교과, 출결, 연수, 공문, 기타)에 넣는다.
const listOf = (it) => AREA_LIST[areaOf(it)];
// 일반 대화·잡담 등 업무와 무관한 쪽지는 Tasks에 넣지 않는다
const isSkipped = (it) => it.relevance === 'not_me' || it.relevance === 'chat';

// ---------- 1) 수집기 ----------
let collector = null;

function scriptPath() {
  // 설치 버전에서는 asar 밖(app.asar.unpacked)에 풀려 있어야 PowerShell이 읽을 수 있다
  return path.join(__dirname, 'collect.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
}

function startCollector(dir) {
  stopCollector();
  fs.mkdirSync(dir, { recursive: true });
  collector = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath(),
      '-OutDir', dir, '-ParentPid', String(process.pid)],
    { windowsHide: true, stdio: 'ignore' }
  );
  collector.on('exit', () => (collector = null));
}

function stopCollector() {
  if (collector) {
    try { collector.kill(); } catch {}
    collector = null;
  }
}

const collectorRunning = () => !!collector;

// 이번 달 수집 건수 (설정 화면 표시용)
function collectedCount(dir) {
  try {
    const d = new Date();
    const f = path.join(dir, `messages_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}.txt`);
    return (fs.readFileSync(f, 'utf8').match(/^====================/gm) || []).length;
  } catch {
    return 0;
  }
}

// ---------- 2-A) AI 자동 실행 (PC에 설치된 Claude Code / Codex CLI 사용) ----------
const { execFileSync } = require('child_process');
const home = process.env.USERPROFILE || '';
const CLI_CANDIDATES = {
  claude: [
    path.join(home, '.local', 'bin', 'claude.exe'),
    path.join(home, '.claude', 'local', 'claude.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'claude.exe'), // winget 설치
    path.join(process.env.APPDATA || '', 'npm', 'claude.cmd'),
  ],
  codex: [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
    path.join(process.env.APPDATA || '', 'npm', 'codex.cmd'),
  ],
};
// 주의: Claude 데스크톱 앱의 claude.exe(…\WindowsApps\Claude_…\app\claude.exe)는 Claude Code가 아니다 → 쓰지 않는다.

// 스토어(MSIX) 앱 조사: Codex 앱 안의 codex.exe 위치, ChatGPT·Claude 데스크톱 앱 설치 여부. 10분 캐시.
let appxCache = null;
function appxInfo() {
  if (appxCache && Date.now() - appxCache.at < 10 * 60 * 1000) return appxCache;
  const info = { at: Date.now(), codexDir: null, chatgpt: false, claudeDesktop: false };
  try {
    const ps = "$c=(Get-AppxPackage -Name OpenAI.Codex).InstallLocation;" +
      "$g=[bool](Get-AppxPackage -Name '*ChatGPT*');$a=[bool](Get-AppxPackage -Name 'Claude');" +
      "@{codex=\"$c\";chatgpt=$g;claude=$a}|ConvertTo-Json -Compress";
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { windowsHide: true, timeout: 10000, encoding: 'utf8' });
    const j = JSON.parse(out.trim());
    info.codexDir = j.codex || null;
    info.chatgpt = !!j.chatgpt;
    info.claudeDesktop = !!j.claude;
  } catch {}
  const la = process.env.LOCALAPPDATA || '';
  if (!info.chatgpt) info.chatgpt = fs.existsSync(path.join(la, 'Microsoft', 'WindowsApps', 'chatgpt-desktop.exe'));
  if (!info.claudeDesktop) info.claudeDesktop = fs.existsSync(path.join(la, 'AnthropicClaude'))
    || fs.existsSync(path.join(la, 'Microsoft', 'WindowsApps', 'claude-desktop.exe'));
  appxCache = info;
  return info;
}

// 실제로 실행되는지 확인 (--version). Claude는 "Claude Code"라고 나와야 함(데스크톱 앱 exe 오선택 방지)
function verifyCli(tool, p) {
  // 데스크톱 앱 exe는 실행하면 창이 뜨므로 아예 시도하지 않는다
  if (/\\WindowsApps\\Claude_|\\AnthropicClaude\\|chatgpt/i.test(p)) return null;
  try {
    const out = execFileSync(p, ['--version'], {
      windowsHide: true, timeout: 20000, encoding: 'utf8', shell: /\.cmd$/i.test(p), stdio: ['ignore', 'pipe', 'pipe'],
    });
    const v = out.trim().split(/\r?\n/)[0] || '';
    if (tool === 'claude' && !/claude code/i.test(v)) return null;
    if (tool === 'codex' && !/codex/i.test(v)) return null;
    return v;
  } catch {
    return null;
  }
}

// 사용자가 "직접 찾기"로 고른 경로 (main.js가 설정에서 넣어 줌)
const customCli = {};
function setCustomCli(tool, p) {
  customCli[tool] = p || null;
  delete cliCache[tool];
}

const cliCache = {}; // tool -> { at, path }
function findCli(tool) {
  const c = cliCache[tool];
  if (c && Date.now() - c.at < 60 * 1000) return c.path;
  let found = null;
  if (customCli[tool] && fs.existsSync(customCli[tool])) found = customCli[tool];
  if (!found) for (const p of CLI_CANDIDATES[tool] || []) if (p && fs.existsSync(p)) { found = p; break; }
  if (!found) {
    try {
      const out = execFileSync('where.exe', [tool], { windowsHide: true, timeout: 5000, encoding: 'utf8' });
      found = out.split(/\r?\n/).map((s) => s.trim())
        .find((s) => /\.(exe|cmd)$/i.test(s) && !/\\WindowsApps\\Claude_/i.test(s)) || null;
    } catch {}
  }
  if (!found && tool === 'codex') {
    // Codex 앱(Microsoft Store)에 들어 있는 CLI — 이 PC에서 직접 실행되는 것 확인함
    const d = appxInfo().codexDir;
    const p = d && path.join(d, 'app', 'resources', 'codex.exe');
    if (p && fs.existsSync(p)) found = p;
  }
  cliCache[tool] = { at: Date.now(), path: found };
  return found;
}

// 설치·로그인하고 돌아왔을 때 바로 다시 찾도록 캐시 비우기
function clearCliCache() {
  for (const k of Object.keys(cliCache)) delete cliCache[k];
  appxCache = null;
}

// ---------- 설치·로그인 도우미 ----------
// 로그인 여부: 각 도구가 로그인하면 만드는 파일로 판단
function cliLoggedIn(tool) {
  const f = tool === 'codex'
    ? path.join(home, '.codex', 'auth.json')
    : path.join(home, '.claude', '.credentials.json');
  return fs.existsSync(f);
}

// Claude Code: Windows 기본 설치 도구(winget)로 Anthropic 공식 패키지 설치. 창 없이 진행.
let installing = null;
const installRunning = () => installing;
function installClaude() {
  return new Promise((resolve) => {
    if (installing) return resolve({ ok: false, error: '이미 설치 중이에요' });
    installing = 'claude';
    let out = '';
    const child = spawn('winget', [
      'install', '--id', 'Anthropic.ClaudeCode', '-e', '--source', 'winget',
      '--accept-package-agreements', '--accept-source-agreements', '--silent', '--disable-interactivity',
    ], { windowsHide: true });
    const keep = (b) => { out = (out + b.toString()).slice(-4000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, 10 * 60 * 1000);
    child.on('error', () => {
      clearTimeout(timer);
      installing = null;
      resolve({ ok: false, error: 'NO_WINGET' });
    });
    child.on('close', () => {
      clearTimeout(timer);
      installing = null;
      delete cliCache.claude;
      const p = findCli('claude');
      resolve(p ? { ok: true, path: p } : { ok: false, error: (out.trim().split(/\r?\n/).pop() || '설치 실패').slice(0, 200) });
    });
  });
}

// 로그인 창(보이는 콘솔)을 띄운다. 브라우저가 열리면 로그인하고 창을 닫으면 끝.
function openLogin(tool) {
  const cli = findCli(tool);
  if (!cli) return false;
  const args = tool === 'codex' ? ['login'] : ['auth', 'login'];
  const title = tool === 'codex' ? 'Codex 로그인' : 'Claude Code 로그인';
  spawn('cmd.exe', ['/c', 'start', title, cli, ...args], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return true;
}

// 설정 화면용: 어떤 AI가 있는지 + 데스크톱 앱만 있는 경우 구분
function cliStatus() {
  const claude = findCli('claude');
  const codex = findCli('codex');
  const a = !claude || !codex ? appxInfo() : {};
  return {
    claude: !!claude,
    codex: !!codex,
    claudeLogin: !!claude && cliLoggedIn('claude'),
    codexLogin: !!codex && cliLoggedIn('codex'),
    installing,
    claudePath: claude, codexPath: codex,
    claudeDesktop: !claude && !!a.claudeDesktop, // Claude 앱만 있고 Claude Code는 없음
    chatgpt: !codex && !!a.chatgpt, // ChatGPT 앱만 있고 Codex는 없음
    custom: { claude: customCli.claude || null, codex: customCli.codex || null },
  };
}

// 쪽지 파일이 바뀌었는지 확인용 서명 (새 쪽지가 없으면 AI를 돌리지 않음)
function messagesSignature(dir) {
  try {
    return fs.readdirSync(dir)
      .filter((n) => /^messages_\d{6}\.txt$/.test(n))
      .map((n) => `${n}:${fs.statSync(path.join(dir, n)).size}`)
      .join('|');
  } catch {
    return '';
  }
}

// ---------- 오래된 쪽지 정리 ----------
// 수집 후 days일이 지났고, AI가 이미 분류한 쪽지(summary·synced.json에 id가 있는 것)만 messages_*.txt에서 지운다.
// 아직 분류하지 않은 쪽지는 오래돼도 남긴다. 중복 수집 방지 기록(seen_hashes.txt)은 그대로라 다시 모이지 않는다.
function cleanOld(dir, days = 30) {
  const known = new Set();
  // Google용·이 PC용 기록 어느 쪽에든 있으면 분류가 끝난 쪽지
  for (const name of ['synced.json', 'synced-local.json']) {
    try { for (const k of Object.keys(readJson(path.join(dir, name), {}))) known.add(k); } catch {}
  }
  try {
    const sdir = path.join(dir, 'summary');
    for (const n of fs.readdirSync(sdir).filter((x) => /\.json$/i.test(x))) {
      const j = readJson(path.join(sdir, n), null);
      if (j && Array.isArray(j.items)) for (const it of j.items) if (it?.id) known.add(String(it.id));
    }
  } catch {}
  const limit = Date.now() - days * 24 * 60 * 60 * 1000;
  let removed = 0, freed = 0;
  let files = [];
  try { files = fs.readdirSync(dir).filter((n) => /^messages_\d{6}\.txt$/.test(n)); } catch {}
  for (const n of files) {
    const f = path.join(dir, n);
    try {
      const raw = fs.readFileSync(f, 'utf8');
      const hasBom = raw.charCodeAt(0) === 0xfeff;
      const text = hasBom ? raw.slice(1) : raw;
      const blocks = text.split(/(?=^={20}\s)/m);
      const keep = [];
      let dropped = 0;
      for (const b of blocks) {
        const m = /^={20}\s+(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\s+\[.*\]\s+id=([0-9a-f]+)/i.exec(b);
        if (m) {
          const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
          if (at < limit && known.has(m[7].toLowerCase())) { dropped++; continue; }
        }
        keep.push(b);
      }
      if (!dropped) continue;
      const rest = keep.join('');
      const before = Buffer.byteLength(raw);
      if (!rest.trim()) fs.unlinkSync(f);
      else {
        const tmp = f + '.tmp';
        fs.writeFileSync(tmp, (hasBom ? '\ufeff' : '') + rest);
        fs.renameSync(tmp, f);
      }
      removed += dropped;
      freed += before - (rest.trim() ? Buffer.byteLength(rest) : 0);
    } catch {}
  }
  return { removed, freed };
}

let aiChild = null;
const aiRunning = () => !!aiChild;

// 프롬프트를 stdin으로 넘겨 창 없이 실행. 쪽지 폴더 안의 파일 읽기/쓰기만 허용.
function runAI(tool, dir, prompt, { timeoutMs = 15 * 60 * 1000 } = {}) {
  return new Promise((resolve) => {
    if (aiChild) return resolve({ ok: false, error: '이미 분류 중이에요' });
    const cli = findCli(tool);
    if (!cli) return resolve({ ok: false, error: `${tool === 'codex' ? 'Codex' : 'Claude Code'}가 이 PC에 설치되어 있지 않아요` });
    const args = tool === 'codex'
      ? ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', dir]
      : ['-p', '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Write,Edit,Glob,Grep'];
    let out = '';
    const keep = (b) => { out = (out + b.toString()).slice(-20000); };
    const child = spawn(cli, args, { cwd: dir, windowsHide: true, shell: /\.cmd$/i.test(cli) });
    aiChild = child;
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, timeoutMs);
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => keep(String(e)));
    child.on('close', (code) => {
      clearTimeout(timer);
      aiChild = null;
      try {
        fs.writeFileSync(path.join(dir, 'ai-log.txt'),
          `[${new Date().toLocaleString('ko-KR')}] ${tool} 종료 코드 ${code}\r\n\r\n${out}`);
      } catch {}
      const lastLine = out.trim().split(/\r?\n/).filter(Boolean).pop() || '';
      resolve(code === 0 ? { ok: true, message: lastLine.slice(0, 200) } : { ok: false, error: `종료 코드 ${code} (ai-log.txt 참고)` });
    });
    child.stdin.end(prompt);
  });
}

function stopAI() {
  if (aiChild) try { aiChild.kill(); } catch {}
}

// ---------- 2) 프롬프트 ----------
function buildPrompt(dir, profile = {}, tool = 'claude', auto = false) {
  const p = profile;
  const me = [
    p.name && `- 이름: ${p.name}`,
    p.homeroom && `- 담임: ${p.homeroom}`,
    p.subject && `- 담당 교과: ${p.subject}`,
    p.duties && `- 담당 업무: ${p.duties}`,
    p.classes && `- 수업 들어가는 반: ${p.classes}`,
  ].filter(Boolean).join('\n') || '- (설정에 내 정보를 적으면 더 정확해집니다)';
  const tt = (p.timetable || '').trim();
  const repeat = auto ? '(이 작업은 위젯이 자동으로 실행했습니다. 한 번만 처리하고 끝내세요.)' : tool === 'codex'
    ? '이 작업을 평일 2시간마다 반복하려면 Codex의 자동 실행(예약) 기능에 이 프롬프트를 등록하세요.'
    : '이 작업을 평일 2시간마다 반복하려면 Claude Code에서 `/loop 2h` 뒤에 이 프롬프트를 붙여 실행하거나, `/schedule`로 예약하세요.';

  return `# 메신저 쪽지 분류 작업 (Google Tasks 위젯용)

작업 폴더: ${dir}
이 폴더의 \`messages_YYYYMM.txt\`에는 내가 메신저에서 열어 본 쪽지가 모여 있습니다.
각 쪽지의 머리줄 형식: \`==================== 수집시각 [창이름] id=<12자리>\`

## 할 일
1. **이번 주(월~일)**에 수집된 쪽지를 읽습니다.
2. 아래 기준으로 분류해 \`summary\\YYYY-Www.json\`(ISO 주차, 예: 2026-W51)을 UTF-8로 **작성/갱신**합니다.
   - 이미 파일이 있으면 기존 항목은 유지하고, 새 쪽지만 추가하거나 바뀐 내용만 고칩니다.
3. **Google Tasks에는 직접 넣지 마세요.** 위젯이 이 JSON을 읽어 자동으로 넣습니다.
4. 쪽지 내용을 이 폴더 밖이나 다른 서비스로 보내지 마세요. 다른 파일은 만들거나 고치지 마세요.
5. 나에게 질문하지 말고, 끝나면 몇 건을 분류했는지만 짧게 알려 주세요.

## 내 정보 (관련성 판단 기준)
${me}${tt ? `\n\n### 내 시간표\n${tt}` : ''}

## 관련성 판단 (relevance)
- 기본은 \`mine\`. 애매하면 \`mine\`.
- \`not_me\`: 본문만 봐도 **확실히** 내가 대상이 아닌 것만. (예: 다른 학년 담임만 대상, 다른 교과 교사만 대상, 내가 수업하지 않는 반·교시의 시간표 변경, 감독·당번 명단에 내 이름이 없음)
- \`chat\`: 업무와 무관한 **일반 대화**. 다음은 모두 \`chat\`입니다.
  · 짧은 답장: "네 알겠습니다", "확인했습니다", "감사합니다", "넵" 등 한두 줄 답
  · 인사·안부: "수고하세요", "좋은 하루 되세요", 축하·위로 인사
  · 이모티콘만 있거나 내용이 거의 없는 쪽지
  · **주고받는 대화**: 업무 이야기라도 서로 의견·질문·답을 주고받는 대화형 쪽지("이거 어떻게 할까요?", "그렇게 하죠", "저는 괜찮아요", 대화 중간의 짧은 의견·확인). 대화 중간 쪽지는 모두 \`chat\`입니다.
  · **경조사·부고**: 결혼·출산·상가 소식 안내
  · **행사 후기·사진 공유**: 지난 행사의 후기, 사진·자료 공유 (다음에 할 일이 따로 없는 것)
  · **영업·홍보**: 업체 홍보, 광고, 외부 설문·이벤트 안내
  · **일방적인 안내·요청**(공지, 공문 안내, 제출·회신·참석 요청, 일정 통보처럼 한 번 전하는 글)만 \`mine\`으로 분류합니다. 대화인지 헷갈리면 처리할 일(제출·회신·참석·기한)이 본문에 분명히 있을 때만 \`mine\`, 없으면 \`chat\`.
- 전체 공지·단체 쪽지와 할 일이 없는 단순 업무 안내(급식 변경, 시설 점검, 결과 보고 등)는 \`chat\`이 **아닙니다**. \`mine\`으로 분류하고 \`action_required\`만 false로 합니다. 기한이 이미 지난 안내도 \`mine\`으로 그대로 넣습니다.
- **다시 열어 본 쪽지**: id가 달라도 본문이 같은 쪽지(공백·줄바꿈만 다름)는 내가 같은 쪽지를 한 번 더 열어 본 것입니다. 이미 항목이 있으면 새로 만들지 말고 \`chat\`, \`exclude_reason\`에 "중복"이라고 적습니다. (위젯도 본문이 같으면 자동으로 걸러 냅니다)
- **반복 쪽지**: 이미 분류한 쪽지와 제목·내용이 거의 같은 쪽지(같은 안내를 다시 보낸 것)는 새로 항목을 만들지 말고 \`chat\`, \`exclude_reason\`에 "중복"이라고 적습니다. 기한이나 내용이 **바뀐** 경우에만 기존 항목을 고칩니다.
- **내가 쓴 글**: 머리줄의 창이름이 \`[쪽지 보내기]\`인 항목은 받은 쪽지가 아니라 내가 쓰고 있는(보내는) 쪽지입니다. 항상 \`chat\`, \`exclude_reason\`에 "내가 쓴 글"이라고 적습니다. (답장 원문이 들어 있어도 새 항목을 만들지 않습니다.)
- \`not_me\`·\`chat\`이면 \`exclude_reason\`에 근거 한 줄. 이 두 가지는 위젯이 Google Tasks에 넣지 않습니다.

## 영역 (area) — 일곱 중 하나
- \`담임\`: 담임 업무 (진학·원서·생활기록부·학급 운영·학부모 안내 등)
- \`수업\`: 교과·수업·평가, 시간표 변경·보강·수업 교체
- \`출결\`: 출결 관련
- \`연수·필수\`: 필수·의무 연수, 나를 대상으로 지정한 연수, 이미 신청해 확정된 연수. notes에 일시·장소·이수 방법, due는 이수(또는 시작) 기한.
- \`연수·신청\`: 희망자 모집·신청 안내 등 선택 연수. due는 신청 기한.
- \`공문\`: 공문 공람·접수·배부 안내, 회신·보고·제출 요청, 문서번호가 적힌 쪽지. notes에 공문 제목, 보낸 부서, 할 일, 회신 기한.
- \`기타\`: 그 밖의 모든 쪽지.
- 여러 영역에 걸치면 우선순위: 연수 → 출결 → 담임 → 수업 → 공문 → 기타. (연수 내용이면 공문으로 왔어도 연수) 애매하면 \`기타\`.
- 분류된 쪽지(\`mine\`)는 area에 따라 Google Tasks의 영역별 목록(담임·학급 / 수업·교과 / 출결 / 연수 / 공문 / 기타)에 들어갑니다. 그래서 **area가 곧 목록**입니다. \`기타\`는 마지막 수단이니, 위 영역 중 하나에라도 해당하면 \`기타\`로 하지 마세요. (예: 생활기록부·학부모·진학 → 담임, 수행평가·시험·보강 → 수업, 체험학습·결석 → 출결)
- 제목 앞 \`[공지]\` 같은 표시는 위젯이 action_required로 붙입니다. **title에 대괄호 표시(\`[담임]\`, \`[생기부]\` 등)를 넣지 마세요.**

## notes 작성 규칙 (할 일의 세부 내용 — 한눈에 읽히게)
- 첫 줄: \`보낸이: 부서 이름\` (모르면 생략). 그다음 **핵심만 짧은 항목**으로, 한 줄에 하나씩 \`- \`로 시작합니다.
- 항목은 **최대 6개**, 한 줄 60자 안팎. 문장을 길게 이어 쓰지 말고 일시·장소·대상·제출처·방법·기한처럼 **사실만** 적습니다.
- 마지막 줄: \`할 일: …\` (내가 할 일과 기한 한 줄). 단순 안내면 생략.
- 첨부 파일은 \`첨부: 파일명\` 한 줄만.
- **원문을 그대로 붙여넣지 마세요.** \`원문:\` 같은 부분을 만들지 않습니다. 쪽지 전체를 옮겨 적지 말고 요약만.
- 좋은 예:
  보낸이: 교육연구부 홍길동
  - 연수기간: 2027.1.25.(월)~29.(금) 5일 20시간
  - 장소: 경남교육연수원
  - 신청기한: 12.21.(월) 17시, 교데통으로 제출
  할 일: 희망 시 12/18(금)까지 서식 작성해 회신

## JSON 형식
\`\`\`json
{
  "week": "2026-W51",
  "generated_at": "2026-12-14T14:00:00+09:00",
  "items": [
    {
      "id": "24a9900592cc",
      "area": "연수·신청",
      "relevance": "mine",
      "exclude_reason": null,
      "title": "학생평가 전문가 기본과정 신청서 제출",
      "notes": "보낸이: 교육연구부 홍길동\\n- 연수기간: 1.25~29 (5일)\\n- 서식 작성해 제출\\n할 일: 희망 시 12/18까지 회신",
      "due": "2026-12-18",
      "action_required": true,
      "collected_at": "2026-12-14 13:27:44"
    }
  ]
}
\`\`\`
- \`relevance\`: \`mine\` | \`not_me\` | \`chat\` 중 하나.
- \`id\`: 머리줄의 id 그대로 (중복 방지 키). 쪽지 하나에 항목 하나.
- \`title\`: 40자 이내, 할 일 중심. 나머지는 \`notes\`.
- \`due\`: 본문에서 확인되는 기한(YYYY-MM-DD), 없으면 null.
- \`action_required\`: 내가 처리할 일(제출·회신·신청·이수·참석 등)이 있으면 true, 단순 안내·공지면 false.

${repeat}
`;
}

// ---------- 3) Google Tasks 반영 ----------
// area가 없는 예전 항목은 예전과 같은 해시가 나오게 한다 (불필요한 수정 방지)
const hashOf = (it) =>
  crypto.createHash('sha1')
    .update(JSON.stringify([it.title, it.notes, it.due, it.action_required, ...(it.area ? [it.area] : [])]))
    .digest('hex').slice(0, 12);

function readJson(f, fallback) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
  } catch {
    return fallback;
  }
}

function writeJson(f, obj) {
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, f);
}

function summaryFiles(dir) {
  const sdir = path.join(dir, 'summary');
  try {
    return fs.readdirSync(sdir)
      .filter((n) => /^\d{4}-W\d{2}\.json$/i.test(n))
      .sort()
      .slice(-4) // 최근 4주만
      .map((n) => path.join(sdir, n));
  } catch {
    return [];
  }
}

// AI가 실수로 붙인 표시는 떼고, 위젯이 정한 표시만 붙인다
const TAG_RE = /^\s*\[[^\]\n]{1,8}\]\s*/; // 맨 앞의 짧은 [표시] (AI가 [생기부]처럼 멋대로 붙인 것 포함)
function prefixOf(it) {
  if (isTodo(it)) return '';
  const area = areaOf(it);
  return '[공지] ' + (area === '연수·필수' ? '[필수] ' : area === '연수·신청' ? '[신청] ' : '');
}

// 세부 내용을 한눈에 읽히게: 「원문:」 이하는 뺀다, 긴 문장은 문장 단위로 쪼개 `- ` 항목으로, 항목 수·길이 제한.
const LABEL_RE = /^(보낸이|할 일|첨부|문의|제출|기한|일시|장소|대상)\s*:/;
function cleanNotes(raw) {
  let text = String(raw || '').replace(/\r\n/g, '\n');
  const cut = text.search(/^\s*원문\s*[:：]/m);
  if (cut >= 0) text = text.slice(0, cut);
  const out = [];
  for (let line of text.split('\n')) {
    line = line.trim();
    if (!line) continue;
    // 문장 끝(마침표·다/요/음/함 뒤 공백)에서 나눈다. 「보낸이: …」 같은 머리말 줄은 첫 문장만 머리말로 두고 나머지는 항목으로.
    const SENT = /(?<=[.!?。]|[다요음함임됨])\s+(?=\S)/;
    if (LABEL_RE.test(line)) {
      const [first, ...rest] = line.split(SENT);
      out.push(first.trim());
      for (const p of rest) if (p.trim()) out.push('- ' + p.trim());
      continue;
    }
    line = line.replace(/^[-•·▪※*]\s*/, '');
    for (const part of line.split(SENT)) {
      const p = part.trim();
      if (p) out.push('- ' + p);
    }
  }
  return out
    .slice(0, 9)
    .map((l) => (l.length > 110 ? l.slice(0, 108).trimEnd() + '…' : l))
    .join('\n');
}

// 줄바꿈·앞뒤 공백 차이는 무시하고 같은 글인지
const sameText = (x, y) => String(x || '').replace(/\r\n/g, '\n').trim() === String(y || '').replace(/\r\n/g, '\n').trim();

function toTask(it) {
  let base = String(it.title || '').trim();
  while (TAG_RE.test(base)) base = base.replace(TAG_RE, '');
  const title = prefixOf(it) + (base || '(제목 없음)').slice(0, 200);
  const t = { title, notes: cleanNotes(it.notes) };
  if (/^\d{4}-\d{2}-\d{2}$/.test(it.due || '')) t.due = `${it.due}T00:00:00.000Z`;
  return t;
}

// 새 규칙(rule 2: 기본 목록 한 곳 / rule 3: 영역별 목록)으로 넣은 것만 옮긴다. 더 예전 규칙 항목은 그 자리에 둔다.
const shouldMove = (prev) => prev.rule >= 2 && prev.rule <= 4 && MOVABLE_LISTS.includes(prev.list);

// 같은 쪽지를 다시 열어 보면 공백·줄 수만 달라 수집기 id가 바뀐다 → 공백을 뺀 본문으로 같은 쪽지인지 판단
const normBody = (t) => String(t || '').replace(/\s+/g, '');
function readBodyFingerprints(dir) {
  const out = {};
  for (const [id, b] of Object.entries(readBodies(dir))) out[id] = b.fp;
  return out;
}
// id → { fp: 공백 뺀 본문 지문, text: 공백 뺀 본문 }
function readBodies(dir) {
  const out = {};
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => /^messages_\d{6}\.txt$/.test(n)); } catch {}
  for (const n of names) {
    let t = '';
    try { t = fs.readFileSync(path.join(dir, n), 'utf8').replace(/\r\n/g, '\n'); } catch { continue; }
    for (const part of t.split(/^={20} /m).slice(1)) {
      const nl = part.indexOf('\n');
      const id = (part.slice(0, nl < 0 ? undefined : nl).match(/id=([0-9a-f]{12})/) || [])[1];
      const body = normBody(part.slice(nl + 1));
      if (id && body.length >= 10) out[id] = { fp: crypto.createHash('sha1').update(body).digest('hex').slice(0, 16), text: body.slice(0, 6000) };
    }
  }
  return out;
}
// 두 본문이 얼마나 비슷한지 0~1 (3글자 조각이 겹치는 비율)
function similarity(a, b) {
  const grams = (t) => {
    const s = new Set();
    for (let i = 0; i + 3 <= t.length; i++) s.add(t.slice(i, i + 3));
    return s;
  };
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const g of A) if (B.has(g)) both++;
  return both / (A.size + B.size - both);
}
// 제목·기한이 같은 반복 쪽지 판별용 (대괄호 표시·공백·기호 무시)
const titleKey = (it) =>
  String(it.title || '').replace(/^(\s*\[[^\]\n]{1,8}\])+/, '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase() + '|' + (it.due || '');

let syncing = false;
// opts.syncedName: 중복·이동 기록 파일 이름 (할 일 저장 위치마다 따로: Google = synced.json, 이 PC = synced-local.json)
async function sync(dir, api, opts = {}) {
  if (syncing) return { skipped: true };
  syncing = true;
  try {
    const files = summaryFiles(dir);
    const items = [];
    for (const f of files) {
      const j = readJson(f, null);
      if (j && Array.isArray(j.items)) items.push(...j.items.filter((x) => x && x.id));
    }
    const syncedFile = path.join(dir, /^[\w.-]+\.json$/.test(opts.syncedName || '') ? opts.syncedName : 'synced.json');
    const synced = readJson(syncedFile, {});
    // 예전 형식 { id: taskId } → { id: { list, task } }
    for (const [k, v] of Object.entries(synced)) if (typeof v === 'string') synced[k] = { list: DEFAULT_LIST, task: v };

    // 목록 준비 (없으면 만든다)
    const lists = await api.listTaskLists();
    const listId = {};
    for (const l of lists) listId[l.title] = l.id;
    listId[TODO_LIST] = '@default';
    const ensure = async (name) => {
      if (name === TODO_LIST) return '@default';
      if (!listId[name]) listId[name] = (await api.addTaskList(name)).id;
      return listId[name];
    };

    let added = 0, updated = 0, moved = 0, excluded = 0;
    // 같은 쪽지(본문) · 같은 제목·기한의 반복 쪽지는 처음 것만 넣는다. 이미 넣은 것은 synced.json에 기록돼 있어 다음 실행에도 막힌다.
    const bodies = readBodies(dir); // id → { fp, text }
    const bodyFp = Object.fromEntries(Object.entries(bodies).map(([id, b]) => [id, b.fp]));
    // 제목·기한이 같을 뿐인 서로 다른 쪽지(예: 반마다 보낸 같은 제목의 안내)를 중복으로 잘못 거르지 않게,
    // 본문이 비슷한지도 확인한다. 본문이 남아 있지 않으면(정리됨) 기한이 있을 때만 제목·기한만으로 판단한다.
    const sameMessage = (it, ownerId) => {
      const a = bodies[it.id]?.text, b = bodies[ownerId]?.text;
      if (a && b) return similarity(a, b) >= (it.due ? 0.5 : 0.8);
      return !!it.due;
    };
    const fpOwner = {}; // 본문 지문 → 처음 넣은 쪽지 id
    const keyOwner = {}; // 제목·기한 → 처음 넣은 쪽지 id
    const byId = new Map(items.map((x) => [x.id, x]));
    for (const [id, p] of Object.entries(synced)) {
      if (!p.task) continue; // 중복으로 걸러 낸 기록은 주인이 아님
      const it0 = byId.get(id);
      if (!p.fp && bodyFp[id]) p.fp = bodyFp[id];
      if (!p.key && it0 && it0.title) p.key = titleKey(it0);
      if (p.fp && !fpOwner[p.fp]) fpOwner[p.fp] = id;
      if (p.key && !keyOwner[p.key]) keyOwner[p.key] = id;
    }
    for (const it of items) {
      const list = listOf(it);
      const prev = synced[it.id];
      const h = hashOf(it);

      if (!prev) {
        if (isSkipped(it)) { excluded++; continue; }
        const fp = bodyFp[it.id];
        const key = it.title ? titleKey(it) : '';
        const owner = (fp && fpOwner[fp]) || (key && keyOwner[key] && sameMessage(it, keyOwner[key]) ? keyOwner[key] : null);
        if (owner && owner !== it.id) {
          synced[it.id] = { dup: owner, at: new Date().toISOString() }; // 다시 열어 본 쪽지 — 할 일을 또 만들지 않음
          excluded++;
          continue;
        }
        const lid = await ensure(list);
        const t = await api.addTask(lid, toTask(it));
        synced[it.id] = { list, task: t.id, hash: h, rule: 4, ...(fp ? { fp } : {}), ...(key ? { key } : {}) };
        if (fp) fpOwner[fp] = it.id;
        if (key) keyOwner[key] = it.id;
        added++;
        continue;
      }
      if (!prev.task) continue; // 중복으로 걸러 낸 쪽지

      const oldLid = listId[prev.list];
      let cur = null;
      if (oldLid) cur = await api.getTask(oldLid, prev.task).catch(() => null);
      if (!cur) continue; // 사용자가 지웠으면 다시 만들지 않음
      if (cur.status === 'completed') continue; // 완료한 작업은 건드리지 않음

      // 새 규칙으로 넣은 할 일끼리만 옮긴다 (기본 목록 한 곳에 넣던 예전 항목 → 영역 목록). 더 예전 규칙으로 들어간 할 일은 그 자리에 둔다.
      if (prev.list !== list && shouldMove(prev)) {
        const lid = await ensure(list);
        const nt = toTask(it);
        // 예전 형식(rule 2·3)에서 사용자가 직접 고친 메모는 새 할 일로 가져간다
        if (prev.rule <= 3 && cur.notes && !sameText(cur.notes, it.notes) && !sameText(cur.notes, nt.notes)) nt.notes = cur.notes;
        const t = await api.addTask(lid, nt);
        await api.deleteTask(oldLid, prev.task).catch(() => {});
        synced[it.id] = { list, task: t.id, hash: h, rule: 4, ...(prev.fp ? { fp: prev.fp } : {}), ...(prev.key ? { key: prev.key } : {}) };
        moved++;
      } else if (prev.rule === 2 || prev.rule === 3 || (prev.hash && prev.hash !== h)) {
        // 내용이 바뀌었거나, 예전 형식(제목 말머리·세부 내용)을 새 형식으로 고침. 예전 형식은 실제로 다를 때만 수정한다.
        const t = toTask(it);
        const old = prev.rule === 2 || prev.rule === 3;
        if (old) {
          // 예전 형식 → 새 형식. 사용자가 직접 고친 제목·메모는 건드리지 않는다:
          //  · 제목은 위젯이 붙인 [말머리]가 아직 그대로일 때만, · 메모는 AI가 쓴 원래 내용 그대로일 때만 바꾼다.
          const patch = {};
          if (cur.title !== t.title && /^\s*\[[^\]\n]{1,8}\]/.test(cur.title || '')) patch.title = t.title;
          if (!sameText(cur.notes, t.notes) && sameText(cur.notes, it.notes)) patch.notes = t.notes;
          if (Object.keys(patch).length) {
            await api.updateTask(oldLid, prev.task, patch);
            updated++;
          }
        } else {
          await api.updateTask(oldLid, prev.task, { title: t.title, notes: t.notes, ...(t.due ? { due: t.due } : {}) });
          updated++;
        }
        prev.hash = h;
        if (old) prev.rule = 4;
      } else if (!prev.hash) {
        prev.hash = h; // 예전 기록: 지금 내용을 기준으로 삼음
      }
    }
    writeJson(syncedFile, synced);
    return { added, updated, moved, excluded, total: items.length, at: new Date().toISOString() };
  } finally {
    syncing = false;
  }
}

module.exports = {
  startCollector, stopCollector, collectorRunning, collectedCount, buildPrompt, sync, LISTS, cleanOld, messagesSignature,
  findCli, runAI, stopAI, aiRunning, messagesSignature, cliStatus, verifyCli, setCustomCli,
  installClaude, installRunning, openLogin, cliLoggedIn, clearCliCache,
  _test: { listOf, areaOf, cleanNotes, similarity, toTask, shouldMove, hashOf, appxInfo, titleKey, readBodyFingerprints },
};
