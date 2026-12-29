// 이 PC에만 저장하는 할 일 (Google 로그인 없이 쓰는 모드)
// tasksApi.js(Google Tasks)와 같은 함수·같은 모양의 데이터를 돌려줘서, 화면·쪽지 정리·알림이 어느 쪽이든 똑같이 동작한다.
//   저장 파일: userData\local-tasks.json  { lists: [{id,title}], tasks: { [listId]: [할 일…] } }
//   할 일: { id, title, notes, due('YYYY-MM-DDT00:00:00.000Z'), status('needsAction'|'completed'), completed, parent, position, updated }
// 파일 읽기·쓰기는 main.js가 init()으로 넘겨 준다 (전원이 꺼져도 안 깨지는 writeJsonSafe 사용).
const crypto = require('crypto');

const DEFAULT_ID = 'local-default';
let io = null; // { read(): obj|null, write(obj) }
let db = null;

function init(fns) {
  io = fns;
  db = null;
}

function load() {
  if (db) return db;
  const raw = io?.read?.();
  db = raw && Array.isArray(raw.lists) && raw.tasks && typeof raw.tasks === 'object' ? raw : { lists: [], tasks: {} };
  if (!db.lists.length) db.lists.push({ id: DEFAULT_ID, title: '내 할 일 목록' });
  for (const l of db.lists) if (!Array.isArray(db.tasks[l.id])) db.tasks[l.id] = [];
  return db;
}
function save() {
  io?.write?.(db);
}

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomBytes(8).toString('hex');
const clone = (o) => JSON.parse(JSON.stringify(o));

// '@default'(쪽지 정리가 쓰는 이름)는 첫 번째(기본) 목록
function listIdOf(id) {
  const d = load();
  if (id === '@default') return d.lists[0].id;
  if (!d.lists.some((l) => l.id === id)) throw new Error('목록을 찾을 수 없어요');
  return id;
}
function findTask(listId, id) {
  const t = load().tasks[listIdOf(listId)].find((x) => x.id === id);
  if (!t) throw new Error('할 일을 찾을 수 없어요');
  return t;
}
const bySubtree = (arr, id) => {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of arr) if (t.parent && ids.has(t.parent) && !ids.has(t.id)) { ids.add(t.id); grew = true; }
  }
  return ids;
};

// ---------- 목록 ----------
async function listTaskLists() {
  return clone(load().lists);
}
async function addTaskList(title) {
  const d = load();
  const l = { id: newId(), title: String(title || '').trim() || '새 목록' };
  d.lists.push(l);
  d.tasks[l.id] = [];
  save();
  return clone(l);
}
async function renameTaskList(listId, title) {
  const l = load().lists.find((x) => x.id === listIdOf(listId));
  l.title = String(title || '').trim() || l.title;
  save();
  return clone(l);
}
async function deleteTaskList(listId) {
  const d = load();
  const id = listIdOf(listId);
  if (id === d.lists[0].id) throw new Error('기본 목록은 삭제할 수 없어요');
  d.lists = d.lists.filter((l) => l.id !== id);
  delete d.tasks[id];
  save();
  return null;
}

// ---------- 할 일 ----------
// Google Tasks처럼 새 할 일은 맨 위, 완료하지 않은 것 → 위치 순서
async function listTasks(listId, showCompleted) {
  const arr = load().tasks[listIdOf(listId)];
  return clone(arr.filter((t) => showCompleted || t.status !== 'completed').sort((a, b) => a.position - b.position));
}
async function getTask(listId, id) {
  return clone(findTask(listId, id));
}
async function addTask(listId, { parent, ...task } = {}) {
  const arr = load().tasks[listIdOf(listId)];
  const top = arr.length ? Math.min(...arr.map((t) => t.position)) : 1;
  const t = {
    id: newId(),
    title: String(task.title || '').slice(0, 1024),
    notes: String(task.notes || '').slice(0, 8192),
    status: task.status === 'completed' ? 'completed' : 'needsAction',
    position: top - 1,
    updated: nowIso(),
  };
  if (task.due) t.due = task.due;
  if (parent && arr.some((x) => x.id === parent)) t.parent = parent;
  if (t.status === 'completed') t.completed = nowIso();
  arr.push(t);
  save();
  return clone(t);
}
async function updateTask(listId, id, patch = {}) {
  const t = findTask(listId, id);
  for (const k of ['title', 'notes', 'due']) {
    if (!(k in patch)) continue;
    if (patch[k] == null || patch[k] === '') {
      if (k === 'due') delete t.due;
      else t[k] = '';
    } else t[k] = String(patch[k]);
  }
  if ('status' in patch) {
    if (patch.status === 'completed') {
      t.status = 'completed';
      t.completed = nowIso();
    } else {
      t.status = 'needsAction';
      delete t.completed;
    }
  }
  t.updated = nowIso();
  save();
  return clone(t);
}
async function deleteTask(listId, id) {
  const lid = listIdOf(listId);
  const d = load();
  const ids = bySubtree(d.tasks[lid], id);
  d.tasks[lid] = d.tasks[lid].filter((t) => !ids.has(t.id));
  save();
  return null;
}
async function clearCompleted(listId) {
  const d = load();
  const lid = listIdOf(listId);
  d.tasks[lid] = d.tasks[lid].filter((t) => t.status !== 'completed');
  save();
  return null;
}

module.exports = {
  init, listTaskLists, listTasks, addTask, updateTask, deleteTask, clearCompleted, getTask, addTaskList,
  renameTaskList, deleteTaskList,
};
