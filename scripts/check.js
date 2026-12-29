// 배포 전 자동 점검 (GitHub Actions에서 설치 파일을 만들기 전에 실행). 문제가 있으면 배포를 멈춘다.
//  1) 모든 .js 문법 검사
//  2) 화면 스크립트가 $('id')로 찾는 요소가 짝 HTML에 실제로 있는지
//     (없으면 스크립트가 중간에 멈춰 위젯이 빈 화면이 됨 — v1.6~1.9.1에서 실제로 있었던 문제)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
let failed = 0;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );
}

for (const f of walk(path.join(root, 'src')).filter((f) => f.endsWith('.js'))) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    failed++;
    console.error('✗ 문법 오류:', path.relative(root, f), '\n', String(e.stderr || e.message));
  }
}

const R = path.join(root, 'src', 'renderer');
const pairs = {
  'app.js': 'index.html', 'calendar.js': 'calendar.html', 'roster.js': 'roster.html', 'meal.js': 'meal.html',
  'timetable.js': 'timetable.html', 'settings.js': 'settings.html', 'setup.js': 'setup.html', 'notice.js': 'notice.html', 'whatsnew.js': 'whatsnew.html',
};
for (const [js, html] of Object.entries(pairs)) {
  if (!fs.existsSync(path.join(R, js))) continue;
  const code = fs.readFileSync(path.join(R, js), 'utf8');
  const page = fs.readFileSync(path.join(R, html), 'utf8');
  const ids = new Set([...code.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)].map((m) => m[1]));
  for (const id of ids) {
    if (!page.includes(`id="${id}"`)) {
      failed++;
      console.error(`✗ ${js}가 찾는 #${id} 가 ${html}에 없음`);
    }
  }
}

// 3) 자동 시험 (가상 데이터): 쪽지 동기화, 이 PC에만 저장하는 할 일
for (const t of ['test-messenger.js', 'test-local-tasks.js']) {
  try {
    execFileSync(process.execPath, [path.join(root, 'scripts', t)], { stdio: 'inherit' });
  } catch {
    failed++;
  }
}

if (failed) {
  console.error(`\n점검 실패 ${failed}건 — 배포를 멈춥니다.`);
  process.exit(1);
}
console.log('✓ 점검 통과');
