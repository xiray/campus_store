'use strict';
/* 账号会话：密码哈希、网页 Cookie / 小程序 token 会话、管理员会话。 */
const crypto = require('crypto');
const store = require('./store');
const { HttpError, parseCookies } = require('./http');

const db = () => store.db;

const SESSION_TTL = 12 * 3600 * 1000;
const REMEMBER_TTL = 30 * 24 * 3600 * 1000;
const MONITOR_PASSWORD = process.env.MONITOR_PASSWORD || 'sasu123456';
const MONITOR_SESSIONS = new Map();

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, user) {
  const expected = Buffer.from(user.passwordHash, 'hex');
  const actual = Buffer.from(hashPassword(password, user.salt), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * 校区核验：注册时必须同时给出 4 位数字校区码和 4 位数字校区密码，
 * 与校区列表里任意一个校区匹配即通过。用哈希后定长比较，避免通过响应时间逐位猜密码。
 * 返回 { ok: true, campus } 或 { ok: false, status, error }。
 */
function verifyCampus(settings, body, campuses) {
  const code = body && body.campusCode != null ? String(body.campusCode) : '';
  const pwd = body && body.campusPassword != null ? String(body.campusPassword) : '';
  if (!/^\d{4}$/.test(code)) return { ok: false, status: 400, error: '请输入 4 位数字校区码' };
  if (!/^\d{4}$/.test(pwd)) return { ok: false, status: 400, error: '请输入 4 位数字校区密码' };
  const s = settings || {};
  let list = Array.isArray(campuses) ? campuses.filter((c) => c && /^\d{4}$/.test(String(c.code || '')) && /^\d{4}$/.test(String(c.password || ''))) : [];
  // 兼容没有 campuses 集合的旧调用：退回 settings 里的单个校区
  if (!list.length) {
    if (/^\d{4}$/.test(String(s.campusCode || '')) && /^\d{4}$/.test(String(s.campusPassword || ''))) {
      list = [{ id: '', name: '默认校区', code: String(s.campusCode), password: String(s.campusPassword) }];
    }
  }
  if (!list.length) return { ok: false, status: 403, error: '校区码核验尚未配置，请联系管理员' };
  const digest = (text) => crypto.createHash('sha256').update(text).digest();
  const want = digest(code + ':' + pwd);
  for (const c of list) {
    if (crypto.timingSafeEqual(want, digest(String(c.code) + ':' + String(c.password)))) {
      return { ok: true, campus: c };
    }
  }
  return { ok: false, status: 403, error: '校区码或校区密码不正确' };
}

/**
 * 管理后台要展示明文密码，但早期账号只存了 scrypt 哈希。
 * 对演示存档（seed 里的账号密码固定是 123456）做一次校验回填；
 * 其他老账号在用户下次登录成功时自动补上（见 /api/login）。
 */
const LEGACY_DEFAULT_PASSWORDS = ['123456'];

function backfillPasswordPlain() {
  let changed = false;
  db().users.forEach((u) => {
    if (u.passwordPlain) return;
    const hit = LEGACY_DEFAULT_PASSWORDS.find((pw) => verifyPassword(pw, u));
    if (hit) {
      u.passwordPlain = hit;
      changed = true;
    }
  });
  if (changed) store.save();
}

/**
 * 取会话令牌。网页端用 HttpOnly Cookie；微信小程序不自动携带 Cookie，
 * 因此同时支持 `x-session-token` 头（登录/注册时按需下发 sessionToken）。
 */
function sessionTokenOf(req) {
  const fromCookie = parseCookies(req).sid;
  if (fromCookie) return fromCookie;
  const fromHeader = req.headers['x-session-token'];
  if (fromHeader) return String(fromHeader).trim();
  const auth = req.headers.authorization || '';
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  return m ? m[1] : '';
}

function isMiniProgram(req, body) {
  return (
    String(req.headers['x-client'] || '').toLowerCase() === 'miniprogram' ||
    !!(body && body.client === 'miniprogram')
  );
}

function createSession(userId, req, ttl, remember) {
  const token = crypto.randomBytes(24).toString('hex');
  db().sessions[token] = {
    userId,
    createdAt: Date.now(),
    lastSeen: Date.now(),
    expires: Date.now() + ttl,
    ip: clientIpOf(req),
    ua: String(req.headers['user-agent'] || '').slice(0, 200),
    remember: !!remember,
  };
  return token;
}

function clientIpOf(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function sessionOf(req) {
  const token = sessionTokenOf(req);
  if (!token) return null;
  const list = db().sessions;
  const s = list[token];
  if (!s) return null;
  if (s.expires < Date.now()) {
    delete list[token];
    store.save();
    return null;
  }
  s.lastSeen = Date.now();
  const user = db().users.find((u) => u.id === s.userId);
  if (!user) return null;
  return { token, session: s, user };
}

function requireUser(req) {
  const s = sessionOf(req);
  if (!s) throw new HttpError(401, '请先登录');
  return s;
}

function monitorOf(req) {
  const cookieToken = parseCookies(req).mnt;
  const headerToken = String(req.headers['x-monitor-token'] || '').trim();
  const token = cookieToken || headerToken;
  const exp = token && MONITOR_SESSIONS.get(token);
  if (!exp || exp < Date.now()) {
    if (token) MONITOR_SESSIONS.delete(token);
    return null;
  }
  return token;
}

function requireMonitor(req) {
  if (!monitorOf(req)) throw new HttpError(401, '需要管理员权限');
}

module.exports = {
  SESSION_TTL,
  REMEMBER_TTL,
  MONITOR_PASSWORD,
  MONITOR_SESSIONS,
  hashPassword,
  verifyPassword,
  verifyCampus,
  backfillPasswordPlain,
  sessionTokenOf,
  isMiniProgram,
  createSession,
  sessionOf,
  requireUser,
  monitorOf,
  requireMonitor,
};
