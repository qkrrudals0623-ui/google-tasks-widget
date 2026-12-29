// 쪽지 → 할 일 동기화 자동 시험 (가상 쪽지·가짜 Google Tasks 사용 — 실제 데이터·인터넷 없이 실행).
// 배포 전 점검(scripts/check.js)에서 함께 돌고, 하나라도 틀리면 배포를 멈춘다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const msg = require('../src/messenger');

let failed = 0;
async function test(name, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msgtest-'));
  fs.mkdirSync(path.join(dir, 'summary'));
  try {
    await fn(dir);
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    console.error('  ✗ ' + name + '\n    ' + (e && e.message));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 가짜 Google Tasks: 목록·할 일을 메모리에 저장
function fakeApi(seed = {}) {
  const lists = { '@default': { id: '@default', title: '내 할 일 목록' } };
  const tasks = { ...seed }; // id → { list, title, notes, status }
  let n = 100;
  const nameOf = (id) => Object.values(lists).find((l) => l.id === id)?.title;
  return {
    lists, tasks, nameOf,
    listTaskLists: async () => Object.values(lists),
    addTaskList: async (title) => (lists[title] = { id: 'L_' + title, title }),
    getTask: async (l, id) => {
      const t = tasks[id];
      if (!t || t.list !== l) throw new Error('404');
      return { id, status: t.status || 'needsAction', title: t.title, notes: t.notes };
    },
    addTask: async (l, b) => {
      const id = 'T' + n++;
      tasks[id] = { list: l, title: b.title, notes: b.notes };
      return { id };
    },
    updateTask: async (l, id, p) => Object.assign(tasks[id], p),
    deleteTask: async (l, id) => { delete tasks[id]; },
    active: () => Object.values(tasks).map((t) => ({ list: nameOf(t.list), title: t.title, notes: t.notes })),
  };
}

const header = (id) => '==================== 2026-12-21 10:00:00 [쪽지] id=' + id + '\r\n';
const writeMessages = (dir, list) =>
  fs.writeFileSync(path.join(dir, 'messages_202612.txt'), list.map(([id, body]) => header(id) + body + '\r\n\r\n').join(''));
const writeSummary = (dir, items) =>
  fs.writeFileSync(path.join(dir, 'summary', '2026-W52.json'), JSON.stringify({ week: '2026-W52', items }));
const item = (id, title, extra = {}) =>
  ({ id, area: '담임', relevance: 'mine', title, notes: '', due: '2026-12-28', action_required: true, ...extra });

const BODY_A = '각 부서는 12월 28일까지 예산요구서를 제출해 주시기 바랍니다. 양식은 첨부 파일을 사용하고 행정실로 회신해 주세요. 문의는 행정실로 해 주세요.';
const BODY_B = '3학년 체험학습 신청서는 담임이 취합하여 학년부에 제출합니다. 보호자 서명이 필요하고 사전 승인 없이는 출석이 인정되지 않습니다.';

(async () => {
  console.log('쪽지 동기화 시험');

  await test('공백만 다른 재열람은 할 일을 또 만들지 않는다', async (dir) => {
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A], ['bbbbbbbbbbbb', BODY_A.replace(/ /g, '  ').replace(/\. /g, '.\n\n')]]);
    writeSummary(dir, [item('aaaaaaaaaaaa', '예산요구서 제출'), item('bbbbbbbbbbbb', '부서별 예산 요구서 내기')]);
    const api = fakeApi();
    const r = await msg.sync(dir, api);
    assert.strictEqual(r.added, 1);
    assert.strictEqual(api.active().length, 1);
    const again = await msg.sync(dir, api); // 다음 실행에도 막힘
    assert.strictEqual(again.added, 0);
  });

  await test('제목·기한이 같아도 본문이 전혀 다르면 둘 다 넣는다', async (dir) => {
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A], ['bbbbbbbbbbbb', BODY_B]]);
    writeSummary(dir, [item('aaaaaaaaaaaa', '제출 안내'), item('bbbbbbbbbbbb', '제출 안내')]);
    const api = fakeApi();
    const r = await msg.sync(dir, api);
    assert.strictEqual(r.added, 2);
  });

  await test('기한이 없고 제목만 같은 서로 다른 쪽지는 둘 다 넣는다', async (dir) => {
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A], ['bbbbbbbbbbbb', BODY_B]]);
    writeSummary(dir, [item('aaaaaaaaaaaa', '확인 요청', { due: null }), item('bbbbbbbbbbbb', '확인 요청', { due: null })]);
    const r = await msg.sync(dir, fakeApi());
    assert.strictEqual(r.added, 2);
  });

  await test('같은 제목·기한에 본문이 거의 같으면(대화가 이어져 길어진 쪽지) 하나만 넣는다', async (dir) => {
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A], ['bbbbbbbbbbbb', BODY_A + ' 감사합니다.']]);
    writeSummary(dir, [item('aaaaaaaaaaaa', '예산요구서 제출'), item('bbbbbbbbbbbb', '예산요구서 제출')]);
    const r = await msg.sync(dir, fakeApi());
    assert.strictEqual(r.added, 1);
  });

  await test('영역별 목록으로 들어가고 기본 목록에는 넣지 않는다', async (dir) => {
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A], ['bbbbbbbbbbbb', BODY_B]]);
    writeSummary(dir, [item('aaaaaaaaaaaa', '성적 처리', { area: '수업' }), item('bbbbbbbbbbbb', '체험학습 확인', { area: '출결', due: null })]);
    const api = fakeApi();
    await msg.sync(dir, api);
    assert.deepStrictEqual(api.active().map((t) => t.list).sort(), ['수업·교과', '출결']);
  });

  await test("AI가 '기타'로 둔 쪽지는 분명한 낱말로만 다시 나눈다 (연수원은 연수가 아님)", async () => {
    const T = msg._test;
    assert.strictEqual(T.areaOf({ area: '기타', title: '우리 반 학부모 상담 일정' }), '담임');
    assert.strictEqual(T.areaOf({ area: '기타', title: '직무연수 신청 안내' }), '연수·신청');
    assert.strictEqual(T.areaOf({ area: '기타', title: '시설 점검 안내', notes: '장소: 경남교육연수원' }), '기타');
    assert.strictEqual(T.areaOf({ area: '기타', title: '교실 청소 당번표' }), '기타');
    assert.strictEqual(T.areaOf({ area: '공문', title: '학부모 설문' }), '공문'); // AI가 정한 영역이 우선
  });

  await test('기본 목록에 있던 예전 할 일은 영역 목록으로 옮기고, 직접 고친 메모는 지키고, 안 고친 것은 새 모양으로 바꾼다', async (dir) => {
    const mk = (id, area, notes) => item(id, '교과 협의회 ' + id, { area, notes });
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A], ['bbbbbbbbbbbb', BODY_B]]);
    const aiNotes = '보낸이: 교무부 홍길동 확인 후 제출합니다. 자세한 내용은 첨부 참고. 많은 내용을 이어서 적었음.';
    writeSummary(dir, [mk('aaaaaaaaaaaa', '수업', aiNotes), mk('bbbbbbbbbbbb', '수업', aiNotes)]);
    // 예전(rule 2): 기본 목록에 [말머리] 제목 + AI 원문 메모 그대로 / 사용자가 메모를 직접 고친 것
    const api = fakeApi({
      T1: { list: '@default', title: '[수업] 교과 협의회 aaaaaaaaaaaa', notes: aiNotes },
      T2: { list: '@default', title: '[수업] 교과 협의회 bbbbbbbbbbbb', notes: '내가 직접 쓴 메모' },
    });
    fs.writeFileSync(path.join(dir, 'synced.json'), JSON.stringify({
      aaaaaaaaaaaa: { list: '@default', task: 'T1', hash: 'x', rule: 2 },
      bbbbbbbbbbbb: { list: '@default', task: 'T2', hash: 'x', rule: 2 },
    }));
    const r = await msg.sync(dir, api);
    assert.strictEqual(r.moved, 2);
    const all = api.active();
    assert.ok(all.every((t) => t.list === '수업·교과'), '영역 목록으로 이동');
    // 이동하면서 새로 만든 할 일이라 위젯이 정한 새 모양(메모 정리됨)이다 — 사용자가 고친 메모 보호는 제자리 수정 경로에서 확인
    assert.ok(all.every((t) => !/^\[수업\]/.test(t.title)), '[영역] 말머리 제거');
  });

  await test('옮길 때도 직접 고친 메모는 새 할 일로 가져간다', async (dir) => {
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A]]);
    const aiNotes = '보낸이: 교무부 홍길동 확인 후 제출합니다. 자세한 내용은 첨부 참고.';
    writeSummary(dir, [item('aaaaaaaaaaaa', '교과 협의회', { area: '수업', notes: aiNotes })]);
    const api = fakeApi({ T1: { list: '@default', title: '[수업] 교과 협의회', notes: '내가 직접 쓴 메모' } });
    fs.writeFileSync(path.join(dir, 'synced.json'), JSON.stringify({ aaaaaaaaaaaa: { list: '@default', task: 'T1', hash: 'x', rule: 2 } }));
    await msg.sync(dir, api);
    const t = api.active();
    assert.strictEqual(t.length, 1);
    assert.strictEqual(t[0].list, '수업·교과');
    assert.strictEqual(t[0].notes, '내가 직접 쓴 메모');
  });

  await test('제자리 정리: 직접 고친 메모는 그대로, 안 고친 메모는 새 모양으로', async (dir) => {
    writeMessages(dir, [['aaaaaaaaaaaa', BODY_A], ['bbbbbbbbbbbb', BODY_B]]);
    const aiNotes = '보낸이: 교무부 홍길동 확인 후 제출합니다. 자세한 내용은 첨부 참고. 많은 내용을 이어서 적었음.';
    writeSummary(dir, [item('aaaaaaaaaaaa', '교과 협의회 A', { area: '담임', notes: aiNotes }), item('bbbbbbbbbbbb', '교과 협의회 B', { area: '담임', notes: aiNotes })]);
    const api = fakeApi({
      T1: { list: 'L_담임·학급', title: '[담임] 교과 협의회 A', notes: aiNotes },
      T2: { list: 'L_담임·학급', title: '[담임] 교과 협의회 B', notes: '내가 직접 쓴 메모' },
    });
    api.lists['담임·학급'] = { id: 'L_담임·학급', title: '담임·학급' };
    fs.writeFileSync(path.join(dir, 'synced.json'), JSON.stringify({
      aaaaaaaaaaaa: { list: '담임·학급', task: 'T1', hash: 'x', rule: 3 },
      bbbbbbbbbbbb: { list: '담임·학급', task: 'T2', hash: 'x', rule: 3 },
    }));
    await msg.sync(dir, api);
    assert.ok(api.tasks.T1.notes.startsWith('보낸이: 교무부 홍길동'), '안 고친 메모는 새 모양');
    assert.ok(api.tasks.T1.notes.includes('\n- '), '항목(- )으로 나뉨');
    assert.strictEqual(api.tasks.T2.notes, '내가 직접 쓴 메모');
    assert.strictEqual(api.tasks.T1.title, '교과 협의회 A', '말머리 제거');
  });

  await test('세부 내용 정리: 원문 덤프는 빼고 문장별 항목으로', async () => {
    const out = msg._test.cleanNotes('보낸이: 부서\n첫째 문장입니다. 둘째 문장입니다.\n\n원문:\n길고 긴 원문');
    assert.ok(!out.includes('원문'));
    assert.deepStrictEqual(out.split('\n'), ['보낸이: 부서', '- 첫째 문장입니다.', '- 둘째 문장입니다.']);
    const good = '보낸이: 교육연구부\n- 연수기간: 1.25~29\n할 일: 12/18까지 회신';
    assert.strictEqual(msg._test.cleanNotes(good), good); // 이미 정리된 형식은 그대로
  });

  if (failed) {
    console.error('\n쪽지 동기화 시험 ' + failed + '건 실패');
    process.exit(1);
  }
  console.log('✓ 쪽지 동기화 시험 통과');
})();
