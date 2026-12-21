// 🤖 AI 사용량 한눈에 — 이 PC에 남는 기록에서 "숫자"만 읽는다(대화 내용은 쓰지 않음).
//  - Codex(GPT): ~/.codex/sessions/YYYY/MM/DD/*.jsonl 의 token_count 줄에 공식 한도 % (5시간·주간)와 리셋 시각이 있다.
//  - Claude Code: ~/.claude/projects/**/*.jsonl 의 응답 줄에 토큰 수만 있다(한도 %는 없음) → 5시간 구간·오늘·7일 합계.
//    5시간 구간: 첫 메시지 시각을 정시로 내린 때부터 5시간(ccusage와 같은 방식, 추정).
//  - Gemini: Gemini CLI 기록(~/.gemini/tmp/*/chats/*.json)이 있으면 세션 수만. 데스크톱·웹 앱은 PC에 기록이 없다.
// 큰 기록 파일은 처음 한 번만 다 읽고, 다음부터는 늘어난 부분만 읽는다.
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const HOME = process.env.USERPROFILE || process.env.HOME || '';
const DAY = 86400000;
const H5 = 5 * 3600000;

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const subdirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };

// ---------- Codex (GPT) ----------
function codexFiles(limit = 6) {
  const root = path.join(HOME, '.codex', 'sessions');
  const out = [];
  for (const y of subdirs(root).sort().reverse())
    for (const m of subdirs(path.join(root, y)).sort().reverse())
      for (const d of subdirs(path.join(root, y, m)).sort().reverse()) {
        const dir = path.join(root, y, m, d);
        let files = [];
        try {
          files = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl'))
            .map((n) => { const p = path.join(dir, n); return { p, t: fs.statSync(p).mtimeMs }; });
        } catch {}
        out.push(...files);
        if (out.length >= limit) return out.sort((a, b) => b.t - a.t).slice(0, limit);
      }
  return out.sort((a, b) => b.t - a.t).slice(0, limit);
}

function readTail(p, bytes = 768 * 1024) {
  const fd = fs.openSync(p, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function codexUsage(now = Date.now()) {
  for (const { p, t } of codexFiles()) {
    let text = '';
    try { text = readTail(p); } catch { continue; }
    const lines = text.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (!l.includes('"rate_limits"')) continue;
      let j;
      try { j = JSON.parse(l); } catch { continue; }
      const rl = j.payload?.rate_limits || j.rate_limits;
      if (!rl?.primary) continue;
      const win = (w) => {
        if (!w) return null;
        const resetsAt = w.resets_at ? w.resets_at * 1000 : null;
        const reset = resetsAt && resetsAt <= now; // 이미 리셋된 구간
        return { used: reset ? 0 : Math.round(Number(w.used_percent) || 0), windowMin: w.window_minutes || null, resetsAt: reset ? null : resetsAt };
      };
      return {
        plan: rl.plan_type || null,
        at: Date.parse(j.timestamp) || t,
        primary: win(rl.primary),
        secondary: win(rl.secondary),
        limited: !!rl.rate_limit_reached_type,
      };
    }
  }
  return null;
}

// ---------- Claude Code ----------
const claudeCache = new Map(); // file -> { offset, entries: [{t, tok, out, model, id}] }

function claudeFiles(since) {
  const root = path.join(HOME, '.claude', 'projects');
  const out = [];
  const walk = (d, depth) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) {
        try { if (fs.statSync(p).mtimeMs >= since) out.push(p); } catch {}
      }
    }
  };
  walk(root, 0);
  return out;
}

async function readNew(p, since) {
  let c = claudeCache.get(p);
  let size = 0;
  try { size = fs.statSync(p).size; } catch { return []; }
  if (!c || size < c.offset) c = { offset: 0, entries: [] }; // 새 파일이거나 줄어들었으면 처음부터
  if (size > c.offset) {
    const stream = fs.createReadStream(p, { start: c.offset, end: size - 1, encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let read = c.offset;
    for await (const line of rl) {
      read += Buffer.byteLength(line, 'utf8') + 1;
      if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      const u = j.message?.usage;
      const t = Date.parse(j.timestamp);
      if (!u || !t || j.type !== 'assistant') continue;
      c.entries.push({
        t,
        id: j.message?.id || j.requestId || j.uuid,
        tok: (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0),
        out: u.output_tokens || 0,
        model: j.message?.model || '',
      });
    }
    // 마지막 줄이 아직 쓰는 중일 수 있으니 실제 읽은 위치까지만 기억(파일 끝 기준)
    c.offset = Math.min(read, size);
  }
  c.entries = c.entries.filter((e) => e.t >= since);
  claudeCache.set(p, c);
  return c.entries;
}

async function claudeUsage(now = Date.now()) {
  if (!exists(path.join(HOME, '.claude', 'projects'))) return null;
  const since = now - 8 * DAY;
  const files = claudeFiles(since);
  const seen = new Set();
  const all = [];
  for (const f of files) {
    for (const e of await readNew(f, since)) {
      if (e.id && seen.has(e.id)) continue; // 같은 응답이 여러 줄로 기록됨
      if (e.id) seen.add(e.id);
      all.push(e);
    }
  }
  for (const k of claudeCache.keys()) if (!files.includes(k)) claudeCache.delete(k);
  if (!all.length) return { at: null, block: null, today: { tok: 0, msgs: 0 }, week: { tok: 0, msgs: 0 } };
  all.sort((a, b) => a.t - b.t);

  // 5시간 구간 나누기
  let block = null;
  for (const e of all) {
    if (!block || e.t >= block.start + H5) {
      const s = new Date(e.t);
      s.setMinutes(0, 0, 0);
      block = { start: s.getTime(), end: s.getTime() + H5, tok: 0, out: 0, msgs: 0 };
    }
    block.tok += e.tok;
    block.out += e.out;
    block.msgs++;
  }
  const active = block && now < block.end ? block : null;

  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const sum = (from) => all.filter((e) => e.t >= from).reduce((a, e) => ({ tok: a.tok + e.tok, msgs: a.msgs + 1 }), { tok: 0, msgs: 0 });
  const models = {};
  for (const e of all) if (e.t >= now - DAY && e.model) models[e.model] = (models[e.model] || 0) + 1;
  const topModel = Object.entries(models).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return {
    at: all[all.length - 1].t,
    block: active,
    today: sum(midnight.getTime()),
    week: sum(now - 7 * DAY),
    model: topModel,
  };
}

// ---------- Gemini ----------
function geminiUsage(now = Date.now()) {
  const root = path.join(HOME, '.gemini', 'tmp');
  if (!exists(root)) return null;
  let today = 0, week = 0, at = 0;
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  for (const h of subdirs(root)) {
    const dir = path.join(root, h, 'chats');
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { continue; }
    for (const n of names) {
      let t = 0;
      try { t = fs.statSync(path.join(dir, n)).mtimeMs; } catch { continue; }
      if (t >= now - 7 * DAY) week++;
      if (t >= midnight.getTime()) today++;
      at = Math.max(at, t);
    }
  }
  return at ? { today, week, at } : null;
}

let busy = null;
async function usage() {
  if (busy) return busy; // 동시에 여러 번 부르면 한 번만 계산
  busy = (async () => {
    const now = Date.now();
    let codex = null, claude = null, gemini = null;
    try { codex = codexUsage(now); } catch {}
    try { claude = await claudeUsage(now); } catch {}
    try { gemini = geminiUsage(now); } catch {}
    return { at: now, codex, claude, gemini };
  })().finally(() => (busy = null));
  return busy;
}

module.exports = { usage, _test: { codexUsage, claudeUsage, geminiUsage } };
