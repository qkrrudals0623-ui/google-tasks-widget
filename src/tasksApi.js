// Google Tasks REST API wrapper
const { getAccessToken } = require('./auth');

const BASE = 'https://tasks.googleapis.com/tasks/v1';

// Chromium 네트워크(Windows 프록시·인증서, 네트워크 변경 감지)를 쓰고, 응답이 없으면 20초 후 포기
let fetchImpl = globalThis.fetch;
try {
  const { net } = require('electron');
  if (net?.fetch) fetchImpl = net.fetch.bind(net);
} catch {}

async function call(method, path, body) {
  const token = await getAccessToken();
  const res = await fetchImpl(BASE + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);
  return json;
}

const enc = encodeURIComponent;

async function listTaskLists() {
  const out = [];
  let pageToken;
  do {
    const q = new URLSearchParams({ maxResults: '100', ...(pageToken ? { pageToken } : {}) });
    const r = await call('GET', `/users/@me/lists?${q}`);
    out.push(...(r.items || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

async function listTasks(listId, showCompleted) {
  const out = [];
  let pageToken;
  do {
    const q = new URLSearchParams({
      maxResults: '100',
      showCompleted: String(!!showCompleted),
      showHidden: String(!!showCompleted),
      ...(pageToken ? { pageToken } : {}),
    });
    const r = await call('GET', `/lists/${enc(listId)}/tasks?${q}`);
    out.push(...(r.items || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

// task.parent 가 있으면 그 할 일의 하위 할 일로 만든다 (API는 parent를 주소 뒤에 붙여야 함)
const addTask = (listId, { parent, ...task }) =>
  call('POST', `/lists/${enc(listId)}/tasks${parent ? `?parent=${enc(parent)}` : ''}`, task);

const updateTask = (listId, taskId, patch) =>
  call('PATCH', `/lists/${enc(listId)}/tasks/${enc(taskId)}`, patch);

const deleteTask = (listId, taskId) =>
  call('DELETE', `/lists/${enc(listId)}/tasks/${enc(taskId)}`);

const clearCompleted = (listId) => call('POST', `/lists/${enc(listId)}/clear`);

const getTask = (listId, taskId) => call('GET', `/lists/${enc(listId)}/tasks/${enc(taskId)}`);

const addTaskList = (title) => call('POST', '/users/@me/lists', { title });
const renameTaskList = (listId, title) => call('PATCH', `/users/@me/lists/${enc(listId)}`, { title });
const deleteTaskList = (listId) => call('DELETE', `/users/@me/lists/${enc(listId)}`);

module.exports = {
  listTaskLists, listTasks, addTask, updateTask, deleteTask, clearCompleted, getTask, addTaskList,
  renameTaskList, deleteTaskList,
};
