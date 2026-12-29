// 「이 PC에만 저장」 할 일(src/localTasks.js) 자동 시험 — 임시 폴더만 사용, 실제 데이터·인터넷 없음.
// 화면과 쪽지 정리가 Google Tasks와 똑같이 쓸 수 있는지(같은 함수·같은 모양)를 확인한다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const local = require('../src/localTasks');
const msg = require('../src/messenger');

let failed = 0;
async function test(name, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localtest-'));
  const file = path.join(dir, 'local-tasks.json');
  const io = {
    read: () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } },
    write: (o) => fs.writeFileSync(file, JSON.stringify(o)),
  };
  local.init(io);
  try {
    await fn(dir, file, io);
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    console.error('  ✗ ' + name + '\n    ' + (e && e.message));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

(async () => {
  console.log('로컬 할 일 시험');

  await test('처음에는 기본 목록 하나, 기본 목록은 지울 수 없다', async () => {
    const lists = await local.listTaskLists();
    assert.strictEqual(lists.length, 1);
    assert.strictEqual(lists[0].title, '내 할 일 목록');
    await assert.rejects(() => local.deleteTaskList(lists[0].id), /기본 목록/);
  });

  await test('목록 추가·이름 바꾸기·삭제', async () => {
    const l = await local.addTaskList('공문');
    await local.renameTaskList(l.id, '공문(수정)');
    assert.ok((await local.listTaskLists()).some((x) => x.title === '공문(수정)'));
    await local.deleteTaskList(l.id);
    assert.strictEqual((await local.listTaskLists()).length, 1);
  });

  await test('할 일 추가는 맨 위, 완료하면 숨겨지고 보이기를 켜면 나온다', async () => {
    const [def] = await local.listTaskLists();
    const a = await local.addTask(def.id, { title: 'A', due: '2026-12-28T00:00:00.000Z' });
    const b = await local.addTask(def.id, { title: 'B', notes: '메모' });
    assert.deepStrictEqual((await local.listTasks(def.id, false)).map((t) => t.title), ['B', 'A']);
    await local.updateTask(def.id, a.id, { status: 'completed' });
    assert.deepStrictEqual((await local.listTasks(def.id, false)).map((t) => t.title), ['B']);
    const all = await local.listTasks(def.id, true);
    const done = all.find((t) => t.id === a.id);
    assert.strictEqual(done.status, 'completed');
    assert.ok(done.completed, '완료 시각이 기록됨');
    await local.updateTask(def.id, a.id, { status: 'needsAction' });
    assert.ok(!(await local.getTask(def.id, a.id)).completed, '다시 열면 완료 시각 삭제');
    // 기한 지우기·제목 고치기
    await local.updateTask(def.id, a.id, { due: null, title: 'A2' });
    const got = await local.getTask(def.id, a.id);
    assert.strictEqual(got.title, 'A2');
    assert.ok(!got.due);
    assert.strictEqual((await local.getTask(def.id, b.id)).notes, '메모');
  });

  await test('하위 할 일과 지우기·완료 항목 모두 지우기', async () => {
    const [def] = await local.listTaskLists();
    const p = await local.addTask(def.id, { title: '부모' });
    const c = await local.addTask(def.id, { title: '자식', parent: p.id });
    assert.strictEqual((await local.getTask(def.id, c.id)).parent, p.id);
    const x = await local.addTask(def.id, { title: '끝낸 일' });
    await local.updateTask(def.id, x.id, { status: 'completed' });
    await local.clearCompleted(def.id);
    assert.ok(!(await local.listTasks(def.id, true)).some((t) => t.id === x.id));
    await local.deleteTask(def.id, p.id); // 부모를 지우면 자식도 사라짐
    assert.strictEqual((await local.listTasks(def.id, true)).length, 0);
  });

  await test("'@default'는 기본 목록, 없는 목록·할 일은 오류", async () => {
    const [def] = await local.listTaskLists();
    await local.addTask('@default', { title: '쪽지 정리용' });
    assert.strictEqual((await local.listTasks(def.id, false)).length, 1);
    await assert.rejects(() => local.listTasks('없는목록', false), /목록/);
    await assert.rejects(() => local.getTask(def.id, '없는할일'), /할 일/);
  });

  await test('파일에 저장되어 다시 시작해도 남는다 (깨진 파일이면 빈 상태로 시작)', async (dir, file, io) => {
    const [def] = await local.listTaskLists();
    await local.addTask(def.id, { title: '남아야 함' });
    local.init(io); // 앱을 다시 켠 것처럼
    assert.deepStrictEqual((await local.listTasks(def.id, false)).map((t) => t.title), ['남아야 함']);
    fs.writeFileSync(file, '{깨진');
    local.init(io);
    assert.strictEqual((await local.listTaskLists()).length, 1);
  });

  await test('쪽지 정리가 로컬 저장소에서도 영역 목록으로 들어가고 다시 열어 본 쪽지는 막힌다', async (dir) => {
    fs.mkdirSync(path.join(dir, 'summary'));
    const body = '각 부서는 12월 28일까지 예산요구서를 제출해 주시기 바랍니다. 양식은 첨부 파일을 사용하고 행정실로 회신해 주세요.';
    const hdr = (id) => '==================== 2026-12-21 10:00:00 [쪽지] id=' + id + '\r\n';
    fs.writeFileSync(path.join(dir, 'messages_202612.txt'), hdr('aaaaaaaaaaaa') + body + '\r\n\r\n' + hdr('bbbbbbbbbbbb') + body.replace(/ /g, '  ') + '\r\n\r\n');
    const item = (id, title, area) => ({ id, area, relevance: 'mine', title, notes: '', due: '2026-12-28', action_required: true });
    fs.writeFileSync(path.join(dir, 'summary', '2026-W52.json'), JSON.stringify({ items: [item('aaaaaaaaaaaa', '예산요구서 제출', '공문'), item('bbbbbbbbbbbb', '예산 요구서 내기', '공문')] }));
    const r = await msg.sync(dir, local, { syncedName: 'synced-local.json' });
    assert.strictEqual(r.added, 1);
    const lists = await local.listTaskLists();
    const gm = lists.find((l) => l.title === '공문');
    assert.ok(gm, '공문 목록이 만들어짐');
    assert.strictEqual((await local.listTasks(gm.id, false)).length, 1);
    assert.ok(fs.existsSync(path.join(dir, 'synced-local.json')) && !fs.existsSync(path.join(dir, 'synced.json')), '이 PC용 기록 파일 사용');
    const again = await msg.sync(dir, local, { syncedName: 'synced-local.json' });
    assert.strictEqual(again.added, 0);
  });

  if (failed) {
    console.error('\n로컬 할 일 시험 ' + failed + '건 실패');
    process.exit(1);
  }
  console.log('✓ 로컬 할 일 시험 통과');
})();
