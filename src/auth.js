// Google OAuth 2.0 (Desktop app, loopback redirect + PKCE)
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, shell, safeStorage } = require('electron');

// 할 일(Tasks)은 항상, 캘린더는 "구글 캘린더 연결"을 켰을 때만 요청한다
const SCOPES = {
  tasks: 'https://www.googleapis.com/auth/tasks',
  calendar: 'https://www.googleapis.com/auth/calendar.events',
};
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const b64url = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function credentialCandidates() {
  return [
    path.join(app.getPath('userData'), 'credentials.json'),
    // installer build: bundled via electron-builder extraResources
    ...(app.isPackaged ? [path.join(process.resourcesPath, 'credentials.json')] : []),
    path.join(app.getAppPath(), 'credentials.json'),
  ];
}

function loadCredentials() {
  for (const p of credentialCandidates()) {
    if (fs.existsSync(p)) {
      const json = JSON.parse(fs.readFileSync(p, 'utf8'));
      const c = json.installed || json.web || json;
      if (c.client_id) return { client_id: c.client_id, client_secret: c.client_secret };
    }
  }
  return null;
}

const tokenFile = () => path.join(app.getPath('userData'), 'token.bin');

function saveRefreshToken(token) {
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(token)
    : Buffer.from('plain:' + token, 'utf8');
  fs.writeFileSync(tokenFile(), data);
}

function loadRefreshToken() {
  if (!fs.existsSync(tokenFile())) return null;
  const data = fs.readFileSync(tokenFile());
  if (data.slice(0, 6).toString('utf8') === 'plain:') return data.slice(6).toString('utf8');
  try {
    return safeStorage.decryptString(data);
  } catch {
    return null;
  }
}

let accessToken = null;
let accessExpiry = 0;

// 사용자가 허락한 권한 목록 (구글 화면에서 항목별로 체크를 뺄 수 있음) — userData\token-scope.txt
const scopeFile = () => path.join(app.getPath('userData'), 'token-scope.txt');
let grantedScope = null;
function rememberScope(scope) {
  if (typeof scope !== 'string' || !scope) return;
  grantedScope = scope;
  try {
    fs.writeFileSync(scopeFile(), scope);
  } catch {}
}
function hasScope(name) {
  if (grantedScope == null) {
    try {
      grantedScope = fs.readFileSync(scopeFile(), 'utf8');
    } catch {
      grantedScope = '';
    }
  }
  return grantedScope.split(/\s+/).includes(SCOPES[name] || name);
}

function isLoggedIn() {
  return !!loadRefreshToken();
}

function logout() {
  accessToken = null;
  accessExpiry = 0;
  if (fs.existsSync(tokenFile())) fs.unlinkSync(tokenFile());
  grantedScope = '';
  try {
    fs.unlinkSync(scopeFile());
  } catch {}
}

// Chromium 네트워크 사용 + 20초 제한 (응답 없이 멈추는 것 방지)
function netFetch(url, opts) {
  let f = globalThis.fetch;
  try {
    const { net } = require('electron');
    if (net?.fetch) f = net.fetch.bind(net);
  } catch {}
  return f(url, { ...opts, signal: AbortSignal.timeout(20000) });
}

// 동시에 여러 요청이 토큰을 새로 받으려 할 때 한 번만 받도록
let refreshing = null;

async function postToken(params) {
  const res = await netFetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error_description || json.error || 'token error');
  return json;
}

function login({ calendar = false } = {}) {
  const creds = loadCredentials();
  if (!creds) return Promise.reject(new Error('credentials.json 파일이 없습니다.'));

  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));

  return new Promise((resolve, reject) => {
    let redirectUri;
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('로그인 시간이 초과되었습니다.'));
    }, 5 * 60 * 1000);

    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const finish = (ok, msg) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<html><body style="font-family:sans-serif;text-align:center;padding-top:80px">
           <h2>${ok ? '✅ 로그인 완료' : '❌ 로그인 실패'}</h2><p>${msg}</p></body></html>`
        );
        clearTimeout(timer);
        server.close();
      };
      try {
        if (url.searchParams.get('state') !== state) throw new Error('state 불일치');
        const err = url.searchParams.get('error');
        if (err) throw new Error(err);
        const code = url.searchParams.get('code');
        const tok = await postToken({
          code,
          client_id: creds.client_id,
          client_secret: creds.client_secret || '',
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        });
        if (!tok.refresh_token) throw new Error('refresh_token을 받지 못했습니다.');
        saveRefreshToken(tok.refresh_token);
        rememberScope(tok.scope);
        accessToken = tok.access_token;
        accessExpiry = Date.now() + (tok.expires_in - 60) * 1000;
        finish(true, '이 창을 닫고 위젯으로 돌아가세요.');
        resolve();
      } catch (e) {
        finish(false, String(e.message || e));
        reject(e);
      }
    });

    server.listen(0, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
      const authUrl =
        AUTH_URL +
        '?' +
        new URLSearchParams({
          client_id: creds.client_id,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: [SCOPES.tasks, ...(calendar ? [SCOPES.calendar] : [])].join(' '),
          include_granted_scopes: 'true', // 전에 허락한 권한(캘린더 등)도 새 로그인에 그대로 포함
          access_type: 'offline',
          prompt: 'consent',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          state,
        });
      shell.openExternal(authUrl);
    });
  });
}

async function getAccessToken() {
  if (accessToken && Date.now() < accessExpiry) return accessToken;
  if (!refreshing) refreshing = refreshAccessToken().finally(() => (refreshing = null));
  return refreshing;
}

async function refreshAccessToken() {
  const creds = loadCredentials();
  const refresh = loadRefreshToken();
  if (!creds || !refresh) throw new Error('NOT_LOGGED_IN');
  try {
    const tok = await postToken({
      client_id: creds.client_id,
      client_secret: creds.client_secret || '',
      refresh_token: refresh,
      grant_type: 'refresh_token',
    });
    rememberScope(tok.scope);
    accessToken = tok.access_token;
    accessExpiry = Date.now() + (tok.expires_in - 60) * 1000;
    return accessToken;
  } catch (e) {
    if (/invalid_grant|expired|revoked/i.test(e.message)) {
      logout();
      throw new Error('NOT_LOGGED_IN');
    }
    throw e;
  }
}

module.exports = { loadCredentials, credentialCandidates, isLoggedIn, login, logout, getAccessToken, hasScope };
