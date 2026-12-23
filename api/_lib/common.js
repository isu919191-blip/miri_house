/* 미리하우스 서버 함수 공통 도구 — Vercel은 api/ 안의 _로 시작하는 폴더를 함수로 만들지 않는다.
 *
 * 환경 변수 (Vercel → Settings → Environment Variables, 저장소에 커밋 금지)
 *   SESSION_SECRET             필수(로그인). 32자 이상 아무 난수 — 로그인 쿠키 서명용
 *   SUPABASE_URL               선택(저장). https://xxxx.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY  선택(저장). Supabase → Project Settings → API → service_role (서버 전용)
 */
'use strict';
const crypto = require('crypto');

function send(res, code, obj, extraHeaders) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!extraHeaders || !extraHeaders['Cache-Control']) res.setHeader('Cache-Control', 'no-store');
  Object.keys(extraHeaders || {}).forEach(k => res.setHeader(k, extraHeaders[k]));
  res.end(JSON.stringify(obj));
}

function redirect(res, url, cookies) {
  res.statusCode = 302;
  if (cookies && cookies.length) res.setHeader('Set-Cookie', cookies);
  res.setHeader('Location', url);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

function query(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  const u = new URL(req.url, 'http://x');
  const o = {};
  u.searchParams.forEach((v, k) => { o[k] = v; });
  return o;
}

async function readBody(req, max) {
  max = max || 256 * 1024;
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new Error('too big'); chunks.push(c); }
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}

function cookies(req) {
  const o = {};
  String(req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return o;
}

function origin(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const proto = req.headers['x-forwarded-proto'] || (/^localhost|^127\./.test(host) ? 'http' : 'https');
  return proto.split(',')[0] + '://' + String(host).split(',')[0];
}

function isHttps(req) { return /^https:/.test(origin(req)); }

function cookieStr(req, name, value, maxAge) {
  return name + '=' + encodeURIComponent(value) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (isHttps(req) ? '; Secure' : '');
}

/* ── 로그인 세션: 서명한 쿠키 한 개. 카카오 회원번호·닉네임만 담는다(전화·이메일 저장 안 함) ── */
const SESSION = 'miri_s';
const SESSION_DAYS = 30;
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function hmac(s) { return b64u(crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update(s).digest()); }

function signSession(user) {
  const body = b64u(JSON.stringify({ id: user.id, nick: user.nick || '', exp: Date.now() + SESSION_DAYS * 864e5 }));
  return body + '.' + hmac(body);
}
function getUser(req) {
  if (!process.env.SESSION_SECRET) return null;
  const v = cookies(req)[SESSION];
  if (!v || v.indexOf('.') < 0) return null;
  const [body, sig] = v.split('.');
  const want = hmac(body);
  if (!sig || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const u = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return u && u.exp > Date.now() && u.id ? { id: String(u.id), nick: String(u.nick || '') } : null;
  } catch (e) { return null; }
}
function sessionCookie(req, user) { return cookieStr(req, SESSION, signSession(user), SESSION_DAYS * 86400); }
function clearCookie(req, name) { return name + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + (isHttps(req) ? '; Secure' : ''); }

/* ── Supabase REST (서버 전용 service_role 키) ── */
function supaReady() { return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY); }
async function supa(path, opt) {
  opt = opt || {};
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/' + path, {
    method: opt.method || 'GET',
    headers: Object.assign({ apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, opt.headers || {}),
    body: opt.body === undefined ? undefined : JSON.stringify(opt.body)
  });
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch (e) { j = null; }
  if (!r.ok) { const err = new Error('supabase ' + r.status); err.status = r.status; err.body = j; throw err; }
  return j;
}

/* 하루 사용 횟수 +1 후 현재 값 (KST 날짜 기준). Supabase가 없으면 null */
async function bump(key) {
  if (!supaReady()) return null;
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const n = await supa('rpc/miri_bump', { method: 'POST', body: { p_key: key, p_day: day } });
  return typeof n === 'number' ? n : parseInt(n, 10) || 0;
}

/* 비로그인 사용자 구분용 — IP를 그대로 저장하지 않고 서명키로 해시한다 */
function ipKey(req) {
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
  return 'ip:' + hmac('ip|' + ip).slice(0, 22);
}

module.exports = { send, redirect, query, readBody, cookies, origin, cookieStr, clearCookie,
  getUser, sessionCookie, supaReady, supa, bump, ipKey, hmac };
