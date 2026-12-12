'use strict';
/* 微信小程序登录：jscode2session、首次绑定临时票据、openid 唯一绑定。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const { HttpError } = require('./http');

const db = () => store.db;

/* 默认用小程序项目里的 AppID；换 AppID 时用 WX_APPID 覆盖。AppSecret 只能走环境变量。 */
function readProjectAppId() {
  try {
    const file = path.join(store.ROOT, 'miniprogram', 'project.config.json');
    return JSON.parse(fs.readFileSync(file, 'utf8')).appid || '';
  } catch (e) {
    return '';
  }
}

const APPID = String(process.env.WX_APPID || readProjectAppId()).trim();
const SECRET = String(process.env.WX_SECRET || '').trim();
const BIND_TTL = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const tickets = new Map();

function configured() {
  return !!(APPID && SECRET);
}

function appId() {
  return APPID;
}

/** 用 wx.login 的 code 换 openid；session_key 不落盘。 */
async function code2Session(code) {
  if (!configured()) throw new HttpError(503, '服务端还没有配置微信登录（需要设置 WX_SECRET）');
  const qs = new URLSearchParams({
    appid: APPID,
    secret: SECRET,
    js_code: String(code || ''),
    grant_type: 'authorization_code',
  });
  let res;
  try {
    res = await fetch('https://api.weixin.qq.com/sns/jscode2session?' + qs.toString(), {
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    throw new HttpError(502, '连不上微信登录服务，请稍后再试');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(502, '微信登录服务返回 HTTP ' + res.status);
  if (!data || data.errcode) {
    const errCode = data && data.errcode;
    const msg = (data && data.errmsg) || '';
    if (errCode === 40029 || errCode === 40163) {
      throw new HttpError(400, '微信登录 code 已失效，请重新点击登录');
    }
    throw new HttpError(502, '微信登录失败' + (msg ? '：' + msg : ''));
  }
  if (!data.openid) throw new HttpError(502, '微信没有返回 openid');
  return { openid: data.openid, unionid: data.unionid || '' };
}

function cleanupTickets() {
  const now = Date.now();
  tickets.forEach((t, key) => {
    if (t.expires < now) tickets.delete(key);
  });
}

/** 第一次微信登录：先发一张 10 分钟有效的绑定票据，不把 openid 下发给小程序。 */
function createBindTicket(openid, unionid) {
  if (tickets.size > 200) cleanupTickets();
  const token = crypto.randomBytes(24).toString('hex');
  tickets.set(token, {
    openid,
    unionid: unionid || '',
    expires: Date.now() + BIND_TTL,
    attempts: 0,
  });
  return token;
}

function peekBindTicket(token) {
  const key = String(token || '').trim();
  const ticket = tickets.get(key);
  if (!ticket) throw new HttpError(401, '微信绑定已失效，请重新点击微信登录');
  if (ticket.expires < Date.now()) {
    tickets.delete(key);
    throw new HttpError(401, '微信绑定已过期，请重新点击微信登录');
  }
  if (ticket.attempts >= MAX_ATTEMPTS) {
    tickets.delete(key);
    throw new HttpError(429, '尝试次数过多，请重新点击微信登录');
  }
  ticket.attempts += 1;
  return ticket;
}

function consumeBindTicket(token) {
  tickets.delete(String(token || '').trim());
}

function findUserByOpenId(openid) {
  return db().users.find((u) => u.wechatOpenId === openid) || null;
}

/** 一个微信只能绑一个账号，一个账号也只能绑一个微信。 */
function bindUser(user, openid, unionid) {
  if (!openid) throw new HttpError(400, '微信身份无效');
  const holder = findUserByOpenId(openid);
  if (holder && holder.id !== user.id) throw new HttpError(409, '这个微信已经绑定其他账号');
  if (user.wechatOpenId && user.wechatOpenId !== openid) {
    throw new HttpError(409, '这个账号已经绑定其他微信');
  }
  user.wechatOpenId = openid;
  if (unionid) user.wechatUnionId = unionid;
  user.wechatBoundAt = user.wechatBoundAt || Date.now();
  store.save();
  return user;
}

module.exports = {
  BIND_TTL,
  configured,
  appId,
  code2Session,
  createBindTicket,
  peekBindTicket,
  consumeBindTicket,
  findUserByOpenId,
  bindUser,
};
