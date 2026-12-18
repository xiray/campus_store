'use strict';
/**
 * 拾集 · 校园二手交易平台
 * 零依赖 Node HTTP 服务：API 路由 + 静态资源 + 管理后台接口。
 * 业务工具按层拆在 lib/：store（数据）/ http（传输）/ auth（会话）/
 * media（上传与静态文件）/ views（序列化）/ ai（内容安全与 AI）/ feed（列表查询）。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./lib/store');
const {
  HttpError, json, fail, parseCookies, setCookie, clearCookie,
  readJSON, readBody, parseMultipart, str, int,
} = require('./lib/http');
const {
  SESSION_TTL, REMEMBER_TTL, MONITOR_PASSWORD, MONITOR_SESSIONS,
  hashPassword, verifyPassword, verifyCampus, backfillPasswordPlain,
  sessionTokenOf, isMiniProgram, createSession, sessionOf, requireUser,
  monitorOf, requireMonitor,
} = require('./lib/auth');
const {
  IMAGE_RE, saveImageWithThumb,
  saveAudioBuffer, storeAudio, normalizeAudioFiles, sweepOrphans,
  sendFile,
} = require('./lib/media');
const {
  repOf, publicUser, pendingCountOf, inquiriesOf,
  itemView, appView, orderView, messageView, notify, pushLog,
} = require('./lib/views');
const { assertListingAllowed, aiDescribe } = require('./lib/ai');
const { feedQuery } = require('./lib/feed');
const { ttlFromEnv, releaseStock, expireOrders } = require('./lib/orders');
const wechat = require('./lib/wechat');
const userService = require('./lib/user-service');
const campuses = require('./lib/campuses');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const STARTED_AT = Date.now();
const PUBLIC_DIR = path.join(store.ROOT, 'public');
const ORDER_TTL_MS = ttlFromEnv();
const parsedSweep = Number(process.env.ORDER_SWEEP_MS);
// 超时订单扫描间隔：默认每分钟一次；测试里可调小
const ORDER_SWEEP_MS = Number.isFinite(parsedSweep) && parsedSweep > 0 ? Math.max(100, parsedSweep) : 60 * 1000;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 8000;
const HEALTH_MIN_FREE_MB = Number(process.env.HEALTH_MIN_FREE_MB) || 32;
const VERSION = require('./package.json').version || '1.0.0';
let shuttingDown = false;

const db = () => store.db;

/** 健康检查：同时看数据库可写性、上传目录、磁盘余量，以及在途关停状态。 */
function healthReport() {
  const sh = store.health();
  const checks = {
    shuttingDown: { ok: !shuttingDown, status: shuttingDown ? 'shutting_down' : 'running' },
    db: { ok: sh.ok, writable: sh.writable, error: sh.error || null },
    uploads: { ok: sh.uploadsWritable, writable: sh.uploadsWritable },
    disk: {
      ok: sh.freeBytes == null ? true : sh.freeBytes >= HEALTH_MIN_FREE_MB * 1024 * 1024,
      freeBytes: sh.freeBytes,
      minFreeBytes: HEALTH_MIN_FREE_MB * 1024 * 1024,
    },
    // AI 未配置时只是降级到模板，不影响服务就绪
    ai: { ok: true, configured: !!db().settings.apiKey },
  };
  const ok = Object.keys(checks).every((k) => checks[k].ok);
  return {
    ok,
    service: 'campus-store',
    status: shuttingDown ? 'shutting_down' : ok ? 'ok' : 'degraded',
    time: Date.now(),
    uptime: Math.floor((Date.now() - STARTED_AT) / 1000),
    version: VERSION,
    checks,
  };
}

/* ------------------------------------------------------------------ API 路由 */

/** 增量拉取：只返回 id 序号大于 after 的消息（消息 id 形如 m123）。 */
function messagesAfter(list, after) {
  const n = parseInt(String(after || '').replace(/^m/, ''), 10);
  if (!Number.isFinite(n)) return list;
  return list.filter((msg) => Number(String(msg.id).replace(/^m/, '')) > n);
}

async function api(req, res, url) {
  let m;
  const p = url.pathname.replace(/\/+$/, '') || '/api';
  const method = req.method;

  /** 注册（含微信绑定注册）前核验校区码：格式不对 400，核验不通过 403；通过后返回匹配的校区。 */
  function assertCampusVerified(body) {
    const r = verifyCampus(db().settings, body, db().campuses);
    if (!r.ok) throw new HttpError(r.status, r.error);
    return r.campus;
  }

  /* ---------- 公共 ---------- */
  // 存活探针：进程还在跑就 200，不依赖任何外部资源
  if (p === '/api/health/live' && method === 'GET') {
    return json(res, 200, { ok: true, service: 'campus-store', time: Date.now(), uptime: Math.floor((Date.now() - STARTED_AT) / 1000) });
  }
  // 就绪探针：数据库可写、上传目录可写、磁盘够用、未在关停中，任一不满足返回 503
  if ((p === '/api/health' || p === '/api/health/ready') && method === 'GET') {
    const report = healthReport();
    return json(res, report.ok ? 200 : 503, report);
  }
  if (p === '/api/categories' && method === 'GET')
    return json(res, 200, { categories: ['全部', ...db().categories] });

  if (p === '/api/register' && method === 'POST') {
    const body = await readJSON(req);
    const realName = str(body.realName, 20);
    const username = str(body.username, 20);
    const className = str(body.className, 24);
    const password = String(body.password || '');
    const password2 = String(body.password2 || '');
    if (realName.length < 2) throw new HttpError(400, '请填写真实姓名（至少 2 个字）');
    if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{3,16}$/.test(username)) throw new HttpError(400, '用户名需 3~16 位，可用中英文、数字、下划线');
    if (password.length < 6) throw new HttpError(400, '密码至少 6 位');
    if (password !== password2) throw new HttpError(400, '两次输入的密码不一致');
    if (!className) throw new HttpError(400, '请填写班级');
    const campus = assertCampusVerified(body);
    if (db().users.some((u) => u.username.toLowerCase() === username.toLowerCase()))
      throw new HttpError(409, '这个用户名已经被注册了');

    const salt = crypto.randomBytes(16).toString('hex');
    const colors = ['#188a5a', '#c9734b', '#3f6fa8', '#8a6bb5', '#b08b2e', '#4c8b7d'];
    const user = {
      id: 'u' + store.next('user'),
      username,
      realName,
      className,
      campusId: campus.id || '',
      campusCode: String(campus.code || body.campusCode),
      campusName: campus.name || '',
      salt,
      passwordHash: hashPassword(password, salt),
      // 管理员后台需要展示明文密码，这里额外保存一份；仅用于校园演示项目
      passwordPlain: password,
      color: colors[db().users.length % colors.length],
      createdAt: Date.now(),
      repSum: 0,
      repCount: 0,
    };
    db().users.push(user);
    const token = createSession(user.id, req, SESSION_TTL, false);
    setCookie(res, 'sid', token, SESSION_TTL);
    store.save();
    pushLog('register', user, `${realName}（@${username}）注册了账号`);
    return json(res, 201, {
      ok: true,
      user: publicUser(user),
      ...(isMiniProgram(req, body) ? { sessionToken: token } : {}),
    });
  }

  if (p === '/api/login' && method === 'POST') {
    const body = await readJSON(req);
    const username = str(body.username, 20);
    const password = String(body.password || '');
    const remember = !!body.remember;
    const user = db().users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    if (!user || !verifyPassword(password, user)) throw new HttpError(401, '用户名或密码不对');
    // 老账号没有存明文密码，登录成功时顺手补上，管理员后台就能看到
    if (user.passwordPlain !== password) user.passwordPlain = password;
    const ttl = remember ? REMEMBER_TTL : SESSION_TTL;
    const token = createSession(user.id, req, ttl, remember);
    setCookie(res, 'sid', token, ttl);
    store.save();
    pushLog('login', user, `${user.realName} 登录了`);
    return json(res, 200, {
      ok: true,
      user: publicUser(user),
      remember,
      ...(isMiniProgram(req, body) ? { sessionToken: token } : {}),
    });
  }

  if (p === '/api/logout' && method === 'POST') {
    const token = sessionTokenOf(req);
    if (token && db().sessions[token]) delete db().sessions[token];
    clearCookie(res, 'sid');
    store.save();
    return json(res, 200, { ok: true });
  }

  if (p === '/api/wechat/status' && method === 'GET') {
    return json(res, 200, { configured: wechat.configured() });
  }

  if (p === '/api/wechat/login' && method === 'POST') {
    const body = await readJSON(req);
    const code = str(body.code, 200);
    if (!code) throw new HttpError(400, '缺少微信登录 code');
    const identity = await wechat.code2Session(code);
    const user = wechat.findUserByOpenId(identity.openid);
    if (!user) {
      // 第一次用微信登录：先发绑定票据，让用户绑定已有账号或注册新账号
      const bindToken = wechat.createBindTicket(identity.openid, identity.unionid);
      return json(res, 200, {
        ok: true,
        needBind: true,
        bindToken,
        expiresIn: Math.floor(wechat.BIND_TTL / 1000),
      });
    }
    const remember = !!body.remember;
    const ttl = remember ? REMEMBER_TTL : SESSION_TTL;
    const token = createSession(user.id, req, ttl, remember);
    setCookie(res, 'sid', token, ttl);
    store.save();
    pushLog('login', user, `${user.realName} 通过微信登录了`);
    return json(res, 200, {
      ok: true,
      user: publicUser(user),
      remember,
      wechat: true,
      ...(isMiniProgram(req, body) ? { sessionToken: token } : {}),
    });
  }

  if (p === '/api/wechat/bind' && method === 'POST') {
    const body = await readJSON(req);
    const bindToken = str(body.bindToken, 100);
    const mode = str(body.mode, 10) || 'login';
    if (mode !== 'login' && mode !== 'register') throw new HttpError(400, '未知的绑定方式');
    const ticket = wechat.peekBindTicket(bindToken);
    const remember = !!body.remember;
    let user;

    if (mode === 'register') {
      const realName = str(body.realName, 20);
      const username = str(body.username, 20);
      const className = str(body.className, 24);
      const password = String(body.password || '');
      const password2 = String(body.password2 || '');
      if (realName.length < 2) throw new HttpError(400, '请填写真实姓名（至少 2 个字）');
      if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{3,16}$/.test(username)) throw new HttpError(400, '用户名需 3~16 位，可用中英文、数字、下划线');
      if (password.length < 6) throw new HttpError(400, '密码至少 6 位');
      if (password !== password2) throw new HttpError(400, '两次输入的密码不一致');
      if (!className) throw new HttpError(400, '请填写班级');
      const campus = assertCampusVerified(body);
      if (db().users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new HttpError(409, '这个用户名已经被注册了');
      if (wechat.findUserByOpenId(ticket.openid)) throw new HttpError(409, '这个微信已经绑定其他账号');

      const salt = crypto.randomBytes(16).toString('hex');
      const colors = ['#188a5a', '#c9734b', '#3f6fa8', '#8a6bb5', '#b08b2e', '#4c8b7d'];
      user = {
        id: 'u' + store.next('user'),
        username,
        realName,
        className,
        campusId: campus.id || '',
        campusCode: String(campus.code || body.campusCode),
        campusName: campus.name || '',
        salt,
        passwordHash: hashPassword(password, salt),
        // 管理员后台需要展示明文密码，这里额外保存一份；仅用于校园演示项目
        passwordPlain: password,
        color: colors[db().users.length % colors.length],
        createdAt: Date.now(),
        repSum: 0,
        repCount: 0,
      };
      db().users.push(user);
      wechat.bindUser(user, ticket.openid, ticket.unionid);
    } else {
      const username = str(body.username, 20);
      const password = String(body.password || '');
      user = db().users.find((u) => u.username.toLowerCase() === username.toLowerCase());
      if (!user || !verifyPassword(password, user)) throw new HttpError(401, '用户名或密码不对');
      // 老账号没有存明文密码，绑定成功时顺手补上
      if (user.passwordPlain !== password) user.passwordPlain = password;
      wechat.bindUser(user, ticket.openid, ticket.unionid);
    }

    wechat.consumeBindTicket(bindToken);
    const ttl = remember ? REMEMBER_TTL : SESSION_TTL;
    const token = createSession(user.id, req, ttl, remember);
    setCookie(res, 'sid', token, ttl);
    store.save();
    if (mode === 'register') pushLog('register', user, `${user.realName}（@${user.username}）注册并绑定了微信`);
    else pushLog('login', user, `${user.realName} 绑定了微信并登录`);
    return json(res, mode === 'register' ? 201 : 200, {
      ok: true,
      user: publicUser(user),
      remember,
      wechat: true,
      ...(isMiniProgram(req, body) ? { sessionToken: token } : {}),
    });
  }

  if (p === '/api/me' && method === 'GET') {
    const s = sessionOf(req);
    if (!s) return json(res, 200, { user: null, unread: 0 });
    const unread = db().notifications.filter((n) => n.userId === s.user.id && !n.read).length;
    const favCount = db().favorites.filter((f) => f.userId === s.user.id).length;
    return json(res, 200, { user: publicUser({ ...s.user, repSum: s.user.repSum }), unread, favCount });
  }

  if (p === '/api/feed' && method === 'GET') {
    const s = sessionOf(req);
    const data = feedQuery(url, s ? s.user : null);
    // 一次遍历算完分类计数与概览，别在 stats 里重复 filter
    const catCounts = new Map();
    let activeItems = 0;
    db().items.forEach((i) => {
      if (i.status !== 'active') return;
      activeItems += 1;
      catCounts.set(i.category, (catCounts.get(i.category) || 0) + 1);
    });
    let pendingApps = 0;
    db().applications.forEach((a) => {
      if (a.status === 'pending') pendingApps += 1;
    });
    const cats = db().categories.map((name) => ({ name, count: catCounts.get(name) || 0 }));
    return json(res, 200, {
      ...data,
      categories: ['全部', ...db().categories],
      catStats: cats,
      summary: {
        items: activeItems,
        users: db().users.length,
        orders: db().orders.length,
        pending: pendingApps,
      },
    });
  }

  /* ---------- 用户主页 ---------- */
  if ((m = p.match(/^\/api\/users\/([A-Za-z0-9]+)$/)) && method === 'GET') {
    const s = sessionOf(req);
    const user = db().users.find((u) => u.id === m[1]);
    if (!user) throw new HttpError(404, '没有找到这位同学');
    const listed = db().items.filter((i) => i.sellerId === user.id && i.status === 'active').length;
    const sold = db().orders.filter((o) => o.sellerId === user.id && (o.status || 'active') === 'completed').length;
    const bought = db().orders.filter((o) => o.buyerId === user.id && (o.status || 'active') === 'completed').length;
    const reviews = [];
    db().orders.forEach((o) => {
      const isSeller = o.sellerId === user.id;
      const isBuyer = o.buyerId === user.id;
      if (!isSeller && !isBuyer) return;
      const role = isSeller ? 'buyer' : 'seller'; // 对方评价我时，评分存在对方的角色位
      if (!o.rated || !o.rated[role]) return;
      const raterId = isSeller ? o.buyerId : o.sellerId;
      const item = db().items.find((i) => i.id === o.itemId);
      reviews.push({
        score: o.rated[role],
        comment: (o.ratingComment && o.ratingComment[role]) || '',
        at: o.completedAt || o.createdAt,
        rater: publicUser(db().users.find((u) => u.id === raterId)),
        raterRole: isSeller ? '买家' : '卖家',
        itemTitle: item ? item.title : '交易',
      });
    });
    reviews.sort((a, b) => b.at - a.at);
    return json(res, 200, {
      user: publicUser(user),
      mine: !!s && s.user.id === user.id,
      stats: {
        listed,
        sold,
        bought,
        reviews: user.repCount || 0,
      },
      items: db()
        .items.filter((i) => i.sellerId === user.id && i.status === 'active')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20)
        .map((i) => itemView(i, s ? s.user : null)),
      reviews: reviews.slice(0, 20),
    });
  }

  if (p === '/api/leaderboard' && method === 'GET') {
    const list = db()
      .users.slice()
      .sort((a, b) => repOf(b) - repOf(a) || (b.repCount || 0) - (a.repCount || 0))
      .slice(0, 8)
      .map((u, idx) => ({
        ...publicUser(u),
        rank: idx + 1,
        // 与同学主页口径保持一致：卖出数按已完成订单统计，而不是「已售罄商品数」
        sold: db().orders.filter((o) => o.sellerId === u.id && (o.status || 'active') === 'completed').length,
        listed: db().items.filter((i) => i.sellerId === u.id && i.status === 'active').length,
      }));
    return json(res, 200, { users: list });
  }

  if (p === '/api/notifications' && method === 'GET') {
    const s = requireUser(req);
    const list = db().notifications.filter((n) => n.userId === s.user.id).slice(0, 30);
    const unread = db().notifications.filter((n) => n.userId === s.user.id && !n.read).length;
    const byType = {};
    list.forEach((n) => {
      if (!n.read) byType[n.type] = (byType[n.type] || 0) + 1;
    });
    const pendingApps = db().applications.filter((a) => a.sellerId === s.user.id && a.status === 'pending').length;
    return json(res, 200, { unread, pendingApps, byType, notifications: list });
  }

  if (p === '/api/notifications/read' && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : null;
    db().notifications.forEach((n) => {
      if (n.userId !== s.user.id) return;
      if (!ids || ids.includes(n.id)) n.read = true;
    });
    store.save();
    return json(res, 200, { ok: true });
  }

  /* ---------- 商品 ---------- */
  if ((m = p.match(/^\/api\/items\/([A-Za-z0-9]+)$/)) && method === 'GET') {
    const s = sessionOf(req);
    const item = db().items.find((i) => i.id === m[1]);
    if (!item) throw new HttpError(404, '商品不存在或已被删除');
    const seller = db().users.find((u) => u.id === item.sellerId);
    const sellerItems = db().items.filter((i) => i.sellerId === item.sellerId && i.status === 'active' && i.id !== item.id).slice(0, 4);
    return json(res, 200, {
      item: itemView(item, s ? s.user : null),
      sellerCard: { ...publicUser(seller), listed: db().items.filter((i) => i.sellerId === item.sellerId && i.status === 'active').length },
      more: sellerItems.map((i) => itemView(i, s ? s.user : null)),
    });
  }

  if (p === '/api/items' && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const title = str(body.title, 60);
    const description = str(body.description, 1200);
    const condition = int(body.condition, 5, 10);
    const qty = int(body.qty, 1, 99);
    const price = Number(body.price);
    const category = str(body.category, 12);
    let images = Array.isArray(body.images) ? body.images.slice(0, 5) : [];
    images = images.map((src) => String(src)).filter((src) => /^\/uploads\/[A-Za-z0-9._-]+$/.test(src));
    if (!title) throw new HttpError(400, '给商品起个名字吧');
    if (!description) throw new HttpError(400, '写点描述，让同学更了解它');
    assertListingAllowed(title, description);
    if (condition == null) throw new HttpError(400, '新旧程度需要在 5~10 之间');
    if (qty == null) throw new HttpError(400, '数量需要是 1~99 的整数');
    if (!Number.isFinite(price) || price <= 0 || price > 99999) throw new HttpError(400, '价格填写有误');
    if (!db().categories.includes(category)) throw new HttpError(400, '请选择一个类别');
    if (!images.length) throw new HttpError(400, '至少上传一张商品图片');

    const item = {
      id: 'i' + store.next('item'),
      sellerId: s.user.id,
      title,
      description,
      condition,
      qty,
      stock: qty,
      price: Number(price.toFixed(2)),
      category,
      images,
      createdAt: Date.now(),
      status: 'active',
    };
    db().items.unshift(item);
    store.save();
    pushLog('publish', s.user, `${s.user.realName} 发布了《${title}》￥${item.price}`);
    return json(res, 201, { ok: true, item: itemView(item, s.user) });
  }

  if ((m = p.match(/^\/api\/items\/([A-Za-z0-9]+)$/)) && (method === 'PATCH' || method === 'PUT')) {
    const s = requireUser(req);
    const body = await readJSON(req);
    const item = db().items.find((i) => i.id === m[1]);
    if (!item) throw new HttpError(404, '商品不存在');
    if (item.sellerId !== s.user.id) throw new HttpError(403, '这不是你的商品');
    if (item.status === 'removed') throw new HttpError(409, '已下架的闲置不能编辑，请重新发布');

    const title = body.title !== undefined ? str(body.title, 60) : item.title;
    const description = body.description !== undefined ? str(body.description, 1200) : item.description;
    const condition = body.condition !== undefined ? int(body.condition, 5, 10) : item.condition;
    const category = body.category !== undefined ? str(body.category, 12) : item.category;
    const price = body.price !== undefined ? Number(body.price) : item.price;
    const stock = body.stock !== undefined ? int(body.stock, 0, 99) : item.stock;
    let images = item.images;
    if (body.images !== undefined) {
      if (!Array.isArray(body.images)) throw new HttpError(400, '图片格式有误');
      images = body.images
        .slice(0, 5)
        .map((src) => String(src))
        .filter((src) => /^\/uploads\/[A-Za-z0-9._-]+$/.test(src));
    }

    if (!title) throw new HttpError(400, '给商品起个名字吧');
    if (!description) throw new HttpError(400, '写点描述，让同学更了解它');
    assertListingAllowed(title, description);
    if (condition == null) throw new HttpError(400, '新旧程度需要在 5~10 之间');
    if (!Number.isFinite(price) || price <= 0 || price > 99999) throw new HttpError(400, '价格填写有误');
    if (stock == null) throw new HttpError(400, '库存需要是 0~99 的整数');
    if (!db().categories.includes(category)) throw new HttpError(400, '请选择一个类别');
    if (!images.length) throw new HttpError(400, '至少保留一张商品图片');

    const oldPrice = item.price;
    const soldCount = Math.max(0, (item.qty || 0) - (item.stock || 0));
    Object.assign(item, {
      title,
      description,
      condition,
      category,
      price: Number(price.toFixed(2)),
      stock,
      qty: soldCount + stock,
      images,
      editedAt: Date.now(),
    });
    if (stock <= 0) item.status = 'soldout';
    else if (item.status === 'soldout') item.status = 'active';

    if (stock <= 0) {
      db().applications.forEach((a) => {
        if (a.itemId !== item.id || a.status !== 'pending') return;
        a.status = 'rejected';
        a.reason = '卖家已把库存调整为 0';
        a.decidedAt = Date.now();
        notify(a.buyerId, 'decision', `《${item.title}》已售罄，你的申请自动关闭`, {
          link: 'applications',
          itemId: item.id,
        });
      });
    }

    if (item.price < oldPrice) {
      db()
        .favorites.filter((f) => f.itemId === item.id)
        .forEach((f) =>
          notify(f.userId, 'price', `你收藏的《${item.title}》降价了：￥${oldPrice} → ￥${item.price}`, {
            link: 'detail',
            itemId: item.id,
          })
        );
    }
    store.save();
    pushLog('edit', s.user, `${s.user.realName} 编辑了《${item.title}》`);
    return json(res, 200, { ok: true, item: itemView(item, s.user) });
  }

  if ((m = p.match(/^\/api\/items\/([A-Za-z0-9]+)$/)) && method === 'DELETE') {
    const s = requireUser(req);
    const item = db().items.find((i) => i.id === m[1]);
    if (!item) throw new HttpError(404, '商品不存在');
    if (item.sellerId !== s.user.id) throw new HttpError(403, '这不是你的商品');
    item.status = 'removed';
    db().applications.forEach((a) => {
      if (a.itemId === item.id && a.status === 'pending') {
        a.status = 'rejected';
        a.reason = '卖家已下架商品';
        a.decidedAt = Date.now();
        notify(a.buyerId, 'decision', `《${item.title}》已被卖家下架，你的申请自动关闭`, { link: 'applications' });
      }
    });
    store.save();
    pushLog('soldout', s.user, `${s.user.realName} 下架了《${item.title}》`);
    return json(res, 200, { ok: true });
  }

  /* ---------- 图片 / AI ---------- */
  if (p === '/api/upload' && method === 'POST') {
    requireUser(req);
    const body = await readJSON(req);
    // thumb 可选：新版小程序会同时上传一张压缩后的列表缩略图
    const saved = saveImageWithThumb(body.image, body.thumb);
    return json(res, 200, { ok: true, url: saved.url, thumb: saved.thumb });
  }

  // 语音走二进制 multipart（wx.uploadFile），不再把几 MB 录音 base64 塞进 JSON
  if (p === '/api/upload/voice' && method === 'POST') {
    requireUser(req);
    const body = await readBody(req, 10 * 1024 * 1024);
    const parts = parseMultipart(req, body);
    const file = parts.find((x) => x.name === 'file' && x.data.length) || parts.find((x) => x.data.length);
    if (!file) throw new HttpError(400, '没有收到语音文件');
    const urlPath = saveAudioBuffer(file.data, file.type);
    return json(res, 200, { ok: true, url: urlPath });
  }

  if (p === '/api/ai/describe' && method === 'POST') {
    requireUser(req);
    const body = await readJSON(req);
    const image = String(body.image || '');
    if (!IMAGE_RE.test(image)) throw new HttpError(400, '图片数据无效');
    const result = await aiDescribe({
      image,
      title: str(body.title, 60),
      category: str(body.category, 12),
      condition: int(body.condition, 5, 10) || 8,
    });
    return json(res, 200, result);
  }

  /* ---------- 申请 / 审批 ---------- */
  if (p === '/api/applications' && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const itemId = str(body.itemId, 20);
    const qty = int(body.qty, 1, 99);
    const note = str(body.note, 200);
    const item = db().items.find((i) => i.id === itemId);
    if (!item) throw new HttpError(404, '商品不存在');
    if (item.status !== 'active') throw new HttpError(409, '这件商品已经下架或售罄了');
    if (item.sellerId === s.user.id) throw new HttpError(400, '不能申请购买自己的商品');
    if (qty == null) throw new HttpError(400, '请选择购买数量');
    if (qty > item.stock) throw new HttpError(409, `库存只剩 ${item.stock} 件了`);
    const dup = db().applications.find((a) => a.itemId === itemId && a.buyerId === s.user.id && a.status === 'pending');
    if (dup) throw new HttpError(409, '你已经提交过申请，等卖家回复吧');

    const app = {
      id: 'a' + store.next('app'),
      itemId,
      buyerId: s.user.id,
      sellerId: item.sellerId,
      qty,
      note,
      status: 'pending',
      createdAt: Date.now(),
      ackBuyer: false,
      orderId: null,
    };
    db().applications.unshift(app);
    notify(item.sellerId, 'apply', `${s.user.realName} 想买《${item.title}》×${qty}${note ? '：' + note : ''}`, {
      link: 'business',
      itemId,
      appId: app.id,
    });
    store.save();
    pushLog('apply', s.user, `${s.user.realName} 申请购买《${item.title}》×${qty}`);
    return json(res, 201, { ok: true, application: appView(app) });
  }

  if ((m = p.match(/^\/api\/applications\/([A-Za-z0-9]+)\/withdraw$/)) && method === 'POST') {
    const s = requireUser(req);
    const app = db().applications.find((a) => a.id === m[1]);
    if (!app) throw new HttpError(404, '申请不存在');
    if (app.buyerId !== s.user.id) throw new HttpError(403, '只能撤回自己的申请');
    if (app.status !== 'pending') throw new HttpError(409, '这条申请已经处理过了，不能撤回');
    const item = db().items.find((i) => i.id === app.itemId);
    app.status = 'withdrawn';
    app.withdrawnAt = Date.now();
    if (item) {
      notify(app.sellerId, 'decision', `${s.user.realName} 撤回了对《${item.title}》的购买申请`, {
        link: 'business',
        itemId: item.id,
        appId: app.id,
      });
    }
    store.save();
    pushLog('withdraw', s.user, `${s.user.realName} 撤回了《${item ? item.title : '商品'}》的购买申请`);
    return json(res, 200, { ok: true });
  }

  if ((m = p.match(/^\/api\/applications\/([A-Za-z0-9]+)\/decide$/)) && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const action = str(body.action, 10);
    const reason = str(body.reason, 120);
    const app = db().applications.find((a) => a.id === m[1]);
    if (!app) throw new HttpError(404, '申请不存在');
    if (app.sellerId !== s.user.id) throw new HttpError(403, '只有卖家可以处理这条申请');
    if (app.status !== 'pending') throw new HttpError(409, '这条申请已经处理过了');
    const item = db().items.find((i) => i.id === app.itemId);
    if (!item) throw new HttpError(404, '商品不存在');

    if (action === 'reject') {
      app.status = 'rejected';
      app.decidedAt = Date.now();
      app.reason = reason;
      notify(app.buyerId, 'decision', `抱歉，卖家拒绝了你的申请《${item.title}》${reason ? '：' + reason : ''}`, {
        link: 'applications',
        itemId: item.id,
      });
      store.save();
      pushLog('reject', s.user, `${s.user.realName} 拒绝了《${item.title}》的一条申请`);
      return json(res, 200, { ok: true, application: appView(app) });
    }

    if (action !== 'approve') throw new HttpError(400, '未知操作');
    if (item.status !== 'active') throw new HttpError(409, '商品已经下架或售罄，无法同意');
    if (item.stock < app.qty) throw new HttpError(409, '库存不足，无法同意（可能已被其他申请占用）');

    item.stock -= app.qty;
    let soldout = false;
    if (item.stock <= 0) {
      item.stock = 0;
      item.status = 'soldout';
      soldout = true;
    }
    const order = {
      id: 'o' + store.next('order'),
      itemId: item.id,
      applicationId: app.id,
      buyerId: app.buyerId,
      sellerId: app.sellerId,
      qty: app.qty,
      unitPrice: item.price,
      createdAt: Date.now(),
      expiresAt: Date.now() + ORDER_TTL_MS,
      status: 'active',
      rated: {},
    };
    db().orders.unshift(order);
    app.status = 'approved';
    app.decidedAt = Date.now();
    app.orderId = order.id;
    app.ackBuyer = false;

    // 只有库存被买完才自动关闭其他待审申请；还有库存时留给卖家逐条处理
    if (soldout) {
      db().applications.forEach((a) => {
        if (a.itemId === item.id && a.status === 'pending' && a.id !== app.id) {
          a.status = 'rejected';
          a.reason = '商品库存已被其他申请买完';
          a.decidedAt = Date.now();
          notify(a.buyerId, 'decision', `《${item.title}》的库存已被其他申请买完，你的申请自动关闭`, { link: 'applications' });
        }
      });
    }

    notify(app.buyerId, 'decision', `卖家同意了你的申请：《${item.title}》×${app.qty}。去和卖家约个面交时间吧`, {
      link: 'orders',
      itemId: item.id,
      orderId: order.id,
    });
    notify(app.buyerId, 'chat', `${s.user.realName} 正在等你确认面交时间`, { link: 'orders', orderId: order.id });
    store.save();
    pushLog('approve', s.user, `${s.user.realName} 同意了《${item.title}》×${app.qty}，成交 ￥${(item.price * app.qty).toFixed(2)}`);
    if (soldout) pushLog('soldout', s.user, `《${item.title}》已售罄并自动下架`);
    return json(res, 200, { ok: true, application: appView(app), order: orderView(order, s.user) });
  }

  if ((m = p.match(/^\/api\/applications\/([A-Za-z0-9]+)\/ack$/)) && method === 'POST') {
    const s = requireUser(req);
    const app = db().applications.find((a) => a.id === m[1]);
    if (!app) throw new HttpError(404, '申请不存在');
    if (app.buyerId !== s.user.id) throw new HttpError(403, '无权操作');
    app.ackBuyer = true;
    store.save();
    return json(res, 200, { ok: true });
  }

  /* ---------- 我的 ---------- */
  if (p === '/api/mine/applications' && method === 'GET') {
    const s = requireUser(req);
    const list = db()
      .applications.filter((a) => a.buyerId === s.user.id && a.status !== 'withdrawn')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(appView);
    return json(res, 200, { applications: list });
  }

  if (p === '/api/mine/orders' && method === 'GET') {
    const s = requireUser(req);
    const list = db()
      .orders.filter((o) => o.buyerId === s.user.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((o) => orderView(o, s.user));
    return json(res, 200, { orders: list });
  }

  if (p === '/api/mine/sales' && method === 'GET') {
    const s = requireUser(req);
    const items = db()
      .items.filter((i) => i.sellerId === s.user.id)
      .sort((a, b) => pendingCountOf(b.id) - pendingCountOf(a.id) || b.createdAt - a.createdAt)
      .map((i) => ({
        item: itemView(i, s.user),
        inquiries: inquiriesOf(i.id),
        applications: db()
          .applications.filter((a) => a.itemId === i.id)
          .sort((a, b) => (a.status === 'pending' ? -1 : 0) - (b.status === 'pending' ? -1 : 0) || b.createdAt - a.createdAt)
          .map(appView),
        orders: db().orders.filter((o) => o.itemId === i.id).map((o) => orderView(o, s.user)),
      }));
    return json(res, 200, { sales: items });
  }

  /* ---------- 收藏 ---------- */
  if (p === '/api/favorites' && method === 'GET') {
    const s = requireUser(req);
    const favs = db().favorites.filter((f) => f.userId === s.user.id).sort((a, b) => b.createdAt - a.createdAt);
    const items = favs
      .map((f) => db().items.find((i) => i.id === f.itemId))
      .filter(Boolean)
      .map((i) => itemView(i, s.user));
    return json(res, 200, { items, count: items.length });
  }

  if ((m = p.match(/^\/api\/favorites\/([A-Za-z0-9]+)$/)) && method === 'POST') {
    const s = requireUser(req);
    const item = db().items.find((i) => i.id === m[1]);
    if (!item) throw new HttpError(404, '商品不存在');
    const idx = db().favorites.findIndex((f) => f.userId === s.user.id && f.itemId === item.id);
    if (idx >= 0) {
      db().favorites.splice(idx, 1);
      store.save();
      return json(res, 200, { ok: true, favorite: false });
    }
    db().favorites.unshift({ userId: s.user.id, itemId: item.id, createdAt: Date.now() });
    if (item.sellerId !== s.user.id) {
      notify(item.sellerId, 'favorite', `有人收藏了你的《${item.title}》`, { itemId: item.id });
    }
    store.save();
    return json(res, 200, { ok: true, favorite: true });
  }

  /* ---------- 售前咨询（按商品 + 买家形成会话） ---------- */
  if ((m = p.match(/^\/api\/chat\/item\/([A-Za-z0-9]+)$/)) && method === 'GET') {
    const s = requireUser(req);
    const item = db().items.find((i) => i.id === m[1]);
    if (!item) throw new HttpError(404, '商品不存在或已被删除');
    const isSeller = s.user.id === item.sellerId;
    const buyerId = isSeller ? str(url.searchParams.get('peer'), 20) : s.user.id;
    if (isSeller && !buyerId) throw new HttpError(400, '缺少对话的买家');
    const buyer = db().users.find((u) => u.id === buyerId);
    if (!buyer) throw new HttpError(404, '这位同学不存在');
    const peer = db().users.find((u) => u.id === (isSeller ? buyerId : item.sellerId));
    const thread = db()
      .messages.filter((x) => x.itemId === item.id && x.buyerId === buyerId && !x.orderId)
      .sort((a, b) => a.createdAt - b.createdAt);
    if (isSeller && !thread.length) throw new HttpError(404, '这位买家还没有发来消息');
    return json(res, 200, {
      mode: 'item',
      item: itemView(item, s.user),
      peer: publicUser(peer),
      role: isSeller ? 'seller' : 'buyer',
      canChat: item.status === 'active' || thread.length > 0,
      messages: messagesAfter(thread, url.searchParams.get('after')).map((x) => messageView(x, s.user)),
    });
  }

  if ((m = p.match(/^\/api\/chat\/item\/([A-Za-z0-9]+)$/)) && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const text = str(body.text, 500);
    const wantsAudio = !!body.audio;
    if (!text && !wantsAudio) throw new HttpError(400, '说点什么吧');
    const item = db().items.find((i) => i.id === m[1]);
    if (!item) throw new HttpError(404, '商品不存在或已被删除');
    const isSeller = s.user.id === item.sellerId;
    const buyerId = isSeller ? str(body.buyerId, 20) : s.user.id;
    if (!buyerId) throw new HttpError(400, '缺少对话的买家');
    const buyer = db().users.find((u) => u.id === buyerId);
    if (!buyer) throw new HttpError(404, '这位同学不存在');
    const exists = db().messages.some((x) => x.itemId === item.id && x.buyerId === buyerId && !x.orderId);
    if (isSeller && !exists) throw new HttpError(404, '这位买家还没有发来消息');
    if (!exists && item.status !== 'active') throw new HttpError(409, '这件闲置已经结束了，无法发起咨询');
    const audio = wantsAudio ? storeAudio(body.audio) : '';
    const duration = Math.max(0, Math.min(120, Math.round(Number(body.duration) || 0)));
    const msg = {
      id: 'm' + store.next('msg'),
      itemId: item.id,
      buyerId,
      fromId: s.user.id,
      text,
      createdAt: Date.now(),
    };
    if (audio) {
      msg.audio = audio;
      msg.duration = duration;
    }
    db().messages.push(msg);
    const otherId = isSeller ? buyerId : item.sellerId;
    const preview = audio ? '发来一条语音' : `${text.slice(0, 40)}${text.length > 40 ? '…' : ''}`;
    notify(otherId, 'chat', `${s.user.realName}：${preview}`, {
      link: 'chat',
      itemId: item.id,
      buyerId,
    });
    store.save();
    pushLog('chat', s.user, `${s.user.realName} 在《${item.title}》下发了条${audio ? '语音' : '咨询'}`);
    return json(res, 201, { ok: true, message: messageView(msg, s.user) });
  }

  /* ---------- 私信 ---------- */
  if ((m = p.match(/^\/api\/chat\/([A-Za-z0-9]+)$/)) && method === 'GET') {
    const s = requireUser(req);
    const order = db().orders.find((o) => o.id === m[1]);
    if (!order) throw new HttpError(404, '会话不存在');
    if (order.buyerId !== s.user.id && order.sellerId !== s.user.id) throw new HttpError(403, '你不在这个会话里');
    const msgs = db().messages.filter((x) => x.orderId === order.id).sort((a, b) => a.createdAt - b.createdAt);
    return json(res, 200, {
      order: orderView(order, s.user),
      messages: messagesAfter(msgs, url.searchParams.get('after')).map((x) => messageView(x, s.user)),
    });
  }

  if ((m = p.match(/^\/api\/chat\/([A-Za-z0-9]+)$/)) && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const text = str(body.text, 500);
    const wantsAudio = !!body.audio;
    const order = db().orders.find((o) => o.id === m[1]);
    if (!order) throw new HttpError(404, '会话不存在');
    if (order.buyerId !== s.user.id && order.sellerId !== s.user.id) throw new HttpError(403, '你不在这个会话里');
    if (!text && !wantsAudio) throw new HttpError(400, '说点什么吧');
    const audio = wantsAudio ? storeAudio(body.audio) : '';
    const duration = Math.max(0, Math.min(120, Math.round(Number(body.duration) || 0)));
    const msg = { id: 'm' + store.next('msg'), orderId: order.id, fromId: s.user.id, text, createdAt: Date.now() };
    if (audio) {
      msg.audio = audio;
      msg.duration = duration;
    }
    db().messages.push(msg);
    const otherId = order.buyerId === s.user.id ? order.sellerId : order.buyerId;
    const item = db().items.find((i) => i.id === order.itemId);
    const preview = audio ? '发来一条语音' : `${text.slice(0, 40)}${text.length > 40 ? '…' : ''}`;
    notify(otherId, 'chat', `${s.user.realName}：${preview}`, {
      link: 'chat',
      orderId: order.id,
      itemId: item ? item.id : null,
    });
    store.save();
    pushLog('chat', s.user, `${s.user.realName} 在《${item ? item.title : '会话'}》里发了条${audio ? '语音' : '私信'}`);
    return json(res, 201, { ok: true, message: messageView(msg, s.user) });
  }

  /* ---------- 订单完成 / 取消 ---------- */
  if ((m = p.match(/^\/api\/orders\/([A-Za-z0-9]+)\/confirm$/)) && method === 'POST') {
    const s = requireUser(req);
    const order = db().orders.find((o) => o.id === m[1]);
    if (!order) throw new HttpError(404, '订单不存在');
    if (order.buyerId !== s.user.id && order.sellerId !== s.user.id) throw new HttpError(403, '你不在这个订单里');
    if ((order.status || 'active') !== 'active') throw new HttpError(409, '这个订单已经结束了');
    // 已经过了确认时限但扫描还没跑到：立刻关单，不能再确认
    if (order.expiresAt && order.expiresAt <= Date.now()) {
      expireOrders({ ttlMs: ORDER_TTL_MS });
      throw new HttpError(409, '订单已超过面交确认时限，已自动关闭并退回库存');
    }
    order.status = 'completed';
    order.completedAt = Date.now();
    order.completedBy = s.user.id;
    const otherId = order.buyerId === s.user.id ? order.sellerId : order.buyerId;
    const otherIsSeller = otherId === order.sellerId;
    const item = db().items.find((i) => i.id === order.itemId);
    notify(otherId, 'order', `${s.user.realName} 确认了《${item ? item.title : '交易'}》面交完成，现在可以互相评价了`, {
      link: otherIsSeller ? 'business' : 'orders',
      orderId: order.id,
      itemId: order.itemId,
    });
    store.save();
    pushLog('complete', s.user, `${s.user.realName} 确认《${item ? item.title : '交易'}》面交完成`);
    return json(res, 200, { ok: true, order: orderView(order, s.user) });
  }

  if ((m = p.match(/^\/api\/orders\/([A-Za-z0-9]+)\/cancel$/)) && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const reason = str(body.reason, 120);
    const order = db().orders.find((o) => o.id === m[1]);
    if (!order) throw new HttpError(404, '订单不存在');
    if (order.buyerId !== s.user.id && order.sellerId !== s.user.id) throw new HttpError(403, '你不在这个订单里');
    if ((order.status || 'active') !== 'active') throw new HttpError(409, '这个订单已经结束了');
    if (order.expiresAt && order.expiresAt <= Date.now()) {
      expireOrders({ ttlMs: ORDER_TTL_MS });
      throw new HttpError(409, '订单已超过面交确认时限，已自动关闭并退回库存');
    }
    order.status = 'cancelled';
    order.cancelledAt = Date.now();
    order.cancelledBy = s.user.id;
    order.cancelReason = reason;
    const item = db().items.find((i) => i.id === order.itemId);
    releaseStock(item, order);
    const otherId = order.buyerId === s.user.id ? order.sellerId : order.buyerId;
    notify(otherId, 'order', `订单已取消：《${item ? item.title : '交易'}》×${order.qty}${reason ? '，原因：' + reason : ''}`, {
      link: otherId === order.sellerId ? 'business' : 'orders',
      orderId: order.id,
      itemId: order.itemId,
    });
    store.save();
    pushLog(
      'cancel',
      s.user,
      `${s.user.realName} 取消了《${item ? item.title : '交易'}》的订单，库存已加回`
    );
    return json(res, 200, { ok: true, order: orderView(order, s.user) });
  }

  /* ---------- 评分 ---------- */
  if ((m = p.match(/^\/api\/orders\/([A-Za-z0-9]+)\/rate$/)) && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const score = int(body.score, 1, 5);
    const comment = str(body.comment, 120);
    const order = db().orders.find((o) => o.id === m[1]);
    if (!order) throw new HttpError(404, '订单不存在');
    if (order.buyerId !== s.user.id && order.sellerId !== s.user.id) throw new HttpError(403, '你不在这个订单里');
    if ((order.status || 'active') !== 'completed') throw new HttpError(409, '面交完成后才能评价');
    if (score == null) throw new HttpError(400, '评分需要在 1~5 之间');
    const role = order.buyerId === s.user.id ? 'buyer' : 'seller';
    if (order.rated[role]) throw new HttpError(409, '你已经评过这次交易了');
    const targetId = role === 'buyer' ? order.sellerId : order.buyerId;
    const target = db().users.find((u) => u.id === targetId);
    if (!target) throw new HttpError(404, '对方账号不存在');
    order.rated[role] = score;
    order.ratingComment = order.ratingComment || {};
    order.ratingComment[role] = comment;
    target.repSum = (target.repSum || 0) + score;
    target.repCount = (target.repCount || 0) + 1;
    const item = db().items.find((i) => i.id === order.itemId);
    notify(targetId, 'rate', `${s.user.realName} 给了你 ${score} 星评价${comment ? '：' + comment : ''}`, {
      // 被评价的是卖家时去「我的生意」，是买家时去「我的购买」
      link: role === 'buyer' ? 'business' : 'orders',
      orderId: order.id,
    });
    store.save();
    pushLog('rate', s.user, `${s.user.realName} 给 ${target.realName} 评了 ${score} 星（《${item ? item.title : '交易'}》）`);
    return json(res, 200, { ok: true, reputation: repOf(target), repCount: target.repCount });
  }

  /* ---------- 监控站 ---------- */
  if (p === '/api/monitor/login' && method === 'POST') {
    const body = await readJSON(req);
    const pw = String(body.password || '');
    const a = Buffer.from(crypto.createHash('sha256').update(pw).digest('hex'));
    const b = Buffer.from(crypto.createHash('sha256').update(MONITOR_PASSWORD).digest('hex'));
    if (!crypto.timingSafeEqual(a, b)) throw new HttpError(401, '密码错误');
    const token = crypto.randomBytes(24).toString('hex');
    MONITOR_SESSIONS.set(token, Date.now() + 12 * 3600 * 1000);
    setCookie(res, 'mnt', token, 12 * 3600 * 1000);
    return json(res, 200, {
      ok: true,
      // 小程序不自动带 Cookie，改用 x-monitor-token 头
      ...(isMiniProgram(req, body) ? { monitorToken: token } : {}),
    });
  }

  if (p === '/api/monitor/logout' && method === 'POST') {
    const token = parseCookies(req).mnt || String(req.headers['x-monitor-token'] || '').trim();
    if (token) MONITOR_SESSIONS.delete(token);
    clearCookie(res, 'mnt');
    return json(res, 200, { ok: true });
  }

  if (p === '/api/monitor/overview' && method === 'GET') {
    requireMonitor(req);
    const now = Date.now();
    const sessions = Object.entries(db().sessions)
      .filter(([, s]) => s.expires > now)
      .sort((a, b) => (b[1].lastSeen || 0) - (a[1].lastSeen || 0))
      .map(([, s]) => {
        const u = db().users.find((x) => x.id === s.userId);
        return {
          user: u ? u.username : '(已删除)',
          realName: u ? u.realName : '',
          ip: s.ip || '-',
          ua: s.ua || '-',
          at: s.createdAt,
          lastSeen: s.lastSeen,
          remember: !!s.remember,
          online: now - (s.lastSeen || 0) < 15 * 60 * 1000,
        };
      });
    const settings = db().settings;
    return json(res, 200, {
      stats: {
        users: db().users.length,
        items: db().items.filter((i) => i.status === 'active').length,
        itemsTotal: db().items.length,
        pending: db().applications.filter((a) => a.status === 'pending').length,
        applications: db().applications.length,
        orders: db().orders.length,
        messages: db().messages.length,
        favorites: db().favorites.length,
        notifications: db().notifications.length,
        sessions: Object.keys(db().sessions).length,
        visits: db().stats.visits || 0,
        online: sessions.filter((s) => s.online).length,
        aiCalls: db().stats.aiCalls || 0,
      },
      sessions: sessions.slice(0, 20),
      server: { uptime: Math.floor((now - STARTED_AT) / 1000), port: PORT, node: process.version, time: now },
      settings: {
        apiKeyMasked: maskKey(settings.apiKey),
        baseUrl: settings.baseUrl,
        model: settings.model,
        configured: !!settings.apiKey,
        campusCode: (campuses.legacyCampus() || {}).code || settings.campusCode,
        campusPassword: (campuses.legacyCampus() || {}).password || settings.campusPassword,
      },
    });
  }

  if (p === '/api/monitor/logs' && method === 'GET') {
    requireMonitor(req);
    return json(res, 200, { logs: db().logs.slice(0, 50) });
  }

  /* ---------- 管理员后台：账号与密码 ---------- */
  if (p === '/api/monitor/users' && method === 'GET') {
    requireMonitor(req);
    const now = Date.now();
    const lastLogin = new Map();
    db().logs.forEach((l) => {
      if (l.type === 'login' && l.actor) lastLogin.set(l.actor, l.at);
    });
    const activeUsers = new Set(
      Object.values(db().sessions)
        .filter((s) => s.expires > now && now - (s.lastSeen || 0) < 15 * 60 * 1000)
        .map((s) => s.userId)
    );
    const users = db().users.map((u) => {
      const campus = campuses.campusOfUser(u);
      return {
        id: u.id,
        username: u.username,
        realName: u.realName,
        className: u.className,
        campusId: campus ? campus.id : u.campusId || '',
        campusCode: campus ? campus.code : u.campusCode || '',
        campusName: campus ? campus.name : u.campusName || '',
        color: u.color,
        createdAt: u.createdAt,
        password: u.passwordPlain || '',
        hasPassword: !!u.passwordPlain,
        online: activeUsers.has(u.id),
        items: db().items.filter((i) => i.sellerId === u.id).length,
        orders: db().orders.filter((o) => o.buyerId === u.id || o.sellerId === u.id).length,
        lastLogin: lastLogin.get(u.username) || null,
      };
    });
    users.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return json(res, 200, { users, total: users.length, online: activeUsers.size });
  }

  if ((m = p.match(/^\/api\/monitor\/users\/([A-Za-z0-9]+)\/password$/)) && method === 'POST') {
    requireMonitor(req);
    const body = await readJSON(req);
    const user = db().users.find((u) => u.id === m[1]);
    if (!user) throw new HttpError(404, '没有找到这个账号');
    let password = String(body.password || '');
    if (!password) password = crypto.randomBytes(4).toString('hex'); // 8 位随机密码
    if (password.length < 6) throw new HttpError(400, '密码至少 6 位');
    const salt = crypto.randomBytes(16).toString('hex');
    user.salt = salt;
    user.passwordHash = hashPassword(password, salt);
    user.passwordPlain = password;
    // 改了密码就让这个账号已有的登录会话失效
    Object.entries(db().sessions).forEach(([token, s]) => {
      if (s.userId === user.id) delete db().sessions[token];
    });
    store.save();
    pushLog('settings', 'monitor', `重置了 ${user.realName}（@${user.username}）的密码`);
    return json(res, 200, { ok: true, id: user.id, password });
  }

  /* ---------- 危险操作：清除数据（商品 / 用户，可单独或一起） ---------- */
  if (p === '/api/monitor/clear-data' && method === 'POST') {
    requireMonitor(req);
    const body = await readJSON(req);
    const wantItems = !!body.items;
    const wantUsers = !!body.users;
    if (!wantItems && !wantUsers) throw new HttpError(400, '至少选择一项要清除的数据');
    if (String(body.confirm || '').trim() !== '清除') throw new HttpError(400, '请输入「清除」两个字确认');

    const before = {
      users: db().users.length,
      items: db().items.length,
      applications: db().applications.length,
      orders: db().orders.length,
      messages: db().messages.length,
      notifications: db().notifications.length,
      favorites: db().favorites.length,
      sessions: Object.keys(db().sessions).length,
    };

    if (wantUsers) {
      // 清账号会连带清掉这些账号名下的商品、申请、订单、私信、收藏、通知和登录态
      db().users = [];
      db().items = [];
      db().applications = [];
      db().orders = [];
      db().messages = [];
      db().favorites = [];
      db().notifications = [];
      db().sessions = {};
    } else {
      // 只清商品：申请 / 订单 / 私信 / 收藏都是围绕商品产生的，一起清掉；
      // 没有指向商品或订单的系统通知保留
      db().items = [];
      db().applications = [];
      db().orders = [];
      db().messages = [];
      db().favorites = [];
      db().notifications = db().notifications.filter((n) => !n.itemId && !n.orderId);
    }
    store.save();

    // 数据清完后，把这些记录引用的图片 / 语音也删掉，避免 uploads 目录越攒越大。
    // 留 60s 宽限：刚上传、还没写进 db 的文件不动。
    const files = sweepOrphans(60 * 1000);

    const parts = [];
    if (wantItems) parts.push(`商品 ${before.items} 件`);
    if (wantUsers) parts.push(`账号 ${before.users} 个`);
    pushLog(
      'danger',
      'monitor',
      `清除了${parts.join('、')}及其关联数据（申请 ${before.applications} 条、订单 ${before.orders} 单、私信 ${before.messages} 条）`
    );

    const wiped = wantItems || wantUsers;
    return json(res, 200, {
      ok: true,
      cleared: {
        items: wiped ? before.items : 0,
        users: wantUsers ? before.users : 0,
        applications: wiped ? before.applications : 0,
        orders: wiped ? before.orders : 0,
        messages: wiped ? before.messages : 0,
        favorites: wiped ? before.favorites : 0,
        notifications: wantUsers ? before.notifications : 0,
        sessions: wantUsers ? before.sessions : 0,
      },
      files,
    });
  }

  if (p === '/api/monitor/settings' && method === 'GET') {
    requireMonitor(req);
    const s = db().settings;
    const legacy = campuses.legacyCampus() || {};
    return json(res, 200, {
      apiKey: '',
      apiKeyMasked: maskKey(s.apiKey),
      baseUrl: s.baseUrl,
      model: s.model,
      configured: !!s.apiKey,
      campusCode: legacy.code || s.campusCode,
      campusPassword: legacy.password || s.campusPassword,
    });
  }

  if (p === '/api/monitor/settings' && method === 'POST') {
    requireMonitor(req);
    const body = await readJSON(req);
    const s = db().settings;
    // 先校验再改内存，避免校验失败时留下未落盘的部分修改
    let nextBaseUrl = null;
    if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
      nextBaseUrl = body.baseUrl.trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^\s/]+/i.test(nextBaseUrl)) throw new HttpError(400, 'Base URL 需要以 http:// 或 https:// 开头');
    }
    // 校区核验配置：4 位数字校区码 + 4 位数字校区密码，必须一起校验通过后才写入
    let nextCampusCode = null;
    let nextCampusPassword = null;
    if (body.campusCode !== undefined) {
      nextCampusCode = String(body.campusCode);
      if (!/^\d{4}$/.test(nextCampusCode)) throw new HttpError(400, '校区码需要是 4 位数字');
    }
    if (body.campusPassword !== undefined) {
      nextCampusPassword = String(body.campusPassword);
      if (!/^\d{4}$/.test(nextCampusPassword)) throw new HttpError(400, '校区密码需要是 4 位数字');
    }
    if (body.clearKey) {
      s.apiKey = '';
    } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      s.apiKey = str(body.apiKey, 200);
    }
    if (nextBaseUrl) s.baseUrl = nextBaseUrl;
    if (typeof body.model === 'string' && body.model.trim()) s.model = str(body.model, 80);
    // 这里编辑的是「默认校区」，同步到 campuses 集合
    const legacy = campuses.legacyCampus();
    let campusChanged = false;
    if (legacy) {
      if (nextCampusCode !== null && nextCampusCode !== legacy.code) {
        legacy.code = nextCampusCode;
        campusChanged = true;
      }
      if (nextCampusPassword !== null && nextCampusPassword !== legacy.password) {
        legacy.password = nextCampusPassword;
        campusChanged = true;
      }
      if (legacy.legacy) campuses.syncLegacyPair(legacy);
    }
    store.save();
    pushLog('settings', 'monitor', campusChanged ? '更新了校区核验配置' : '更新了 DeepSeek API 配置');
    return json(res, 200, {
      ok: true,
      settings: {
        apiKey: '',
        apiKeyMasked: maskKey(s.apiKey),
        baseUrl: s.baseUrl,
        model: s.model,
        configured: !!s.apiKey,
        campusCode: legacy ? legacy.code : s.campusCode,
        campusPassword: legacy ? legacy.password : s.campusPassword,
      },
    });
  }

  /* ---------- 学生 / 校区批量管理（/user 页面） ---------- */
  if (p.startsWith('/api/user/')) return userService.handle(req, res, url, p);

  throw new HttpError(404, '接口不存在');
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '••••';
  return key.slice(0, 4) + '••••' + key.slice(-4);
}

/* ------------------------------------------------------------------ 静态文件 */

function servePublic(res, rel) {
  const abs = path.join(PUBLIC_DIR, rel);
  if (!abs.startsWith(PUBLIC_DIR)) return notFound(res);
  sendFile(res, abs, path.extname(abs).toLowerCase());
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(
    '<!doctype html><meta charset="utf-8"><title>页面走丢了 · 拾集</title>' +
      '<style>body{min-height:100vh;margin:0;display:grid;place-items:center;background:#f7f5f0;color:#1c2320;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}' +
      'main{text-align:center;padding:32px}h1{font-size:56px;margin:0 0 12px;letter-spacing:-2px}p{color:#5c6763;margin:0 0 24px}' +
      'a{color:#188a5a;font-weight:600;text-decoration:none;border-bottom:1px solid currentColor;padding-bottom:2px}</style>' +
      '<main><h1>404</h1><p>这个页面好像被人捡走了。</p><a href="/">回到拾集 →</a></main>'
  );
}

/* ------------------------------------------------------------------ 服务器 */

backfillPasswordPlain();
normalizeAudioFiles();
{
  const swept = sweepOrphans();
  if (swept.removed) {
    console.log(`[uploads] 清理了 ${swept.removed} 个无引用文件（${(swept.bytes / 1024).toFixed(0)} KB）`);
  }
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (e) {
    return notFound(res);
  }

  res.setHeader('Referrer-Policy', 'same-origin');

  try {
    if (pathname.startsWith('/api/')) {
      await api(req, res, url);
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (pathname === '/' || pathname === '/index.html') {
        db().stats.visits = (db().stats.visits || 0) + 1;
        store.save();
        return servePublic(res, 'index.html');
      }
      if (pathname === '/monitor' || pathname === '/monitor/') {
        res.writeHead(302, { Location: '/admin' });
        return res.end();
      }
      if (pathname === '/admin' || pathname === '/admin/') return servePublic(res, 'admin.html');
      if (pathname === '/user' || pathname === '/user/') return servePublic(res, 'user.html');
      if (pathname === '/intro' || pathname === '/intro/') return servePublic(res, 'intro.html');

      if (pathname.startsWith('/uploads/')) {
        const name = path.basename(pathname);
        const abs = path.join(store.UPLOAD_DIR, name);
        if (!abs.startsWith(store.UPLOAD_DIR)) return notFound(res);
        return sendFile(res, abs, path.extname(abs).toLowerCase());
      }

      const rel = pathname.replace(/^\/+/, '');
      if (rel.includes('..')) return notFound(res);
      const abs = path.join(PUBLIC_DIR, rel);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        return sendFile(res, abs, path.extname(abs).toLowerCase());
      }
    }

    notFound(res);
  } catch (err) {
    if (res.headersSent) return res.end();
    fail(res, err);
  } finally {
    if (process.env.VERBOSE) {
      console.log(`${req.method} ${pathname} ${res.statusCode} ${Date.now() - started}ms`);
    }
  }
});

const sessionTimer = setInterval(() => {
  const now = Date.now();
  let changed = false;
  Object.entries(db().sessions).forEach(([token, s]) => {
    if (s.expires < now) {
      delete db().sessions[token];
      changed = true;
    }
  });
  MONITOR_SESSIONS.forEach((exp, token) => {
    if (exp < now) MONITOR_SESSIONS.delete(token);
  });
  if (changed) store.save();
}, 60 * 1000).unref();

// 每 6 小时清一次没有数据库引用的上传文件（24 小时内的新文件不动）
const orphanTimer = setInterval(() => {
  const swept = sweepOrphans();
  if (swept.removed) {
    console.log(`[uploads] 清理了 ${swept.removed} 个无引用文件（${(swept.bytes / 1024).toFixed(0)} KB）`);
  }
}, 6 * 3600 * 1000).unref();

// 启动时先给存量进行中订单补上截止时间并关掉已超时的，之后定时扫描
{
  const r = expireOrders({ ttlMs: ORDER_TTL_MS });
  if (r.expired) console.log(`[orders] 启动时自动关闭了 ${r.expired} 个超时未确认的订单`);
}
const orderTimer = setInterval(() => {
  const r = expireOrders({ ttlMs: ORDER_TTL_MS });
  if (r.expired) console.log(`[orders] 自动关闭了 ${r.expired} 个超时未确认的订单`);
}, ORDER_SWEEP_MS).unref();

server.listen(PORT, HOST, () => {
  console.log(`\n  拾集 · 校园二手集市 API`);
  console.log(`  ➜  状态页  http://localhost:${PORT}/`);
  console.log(`  ➜  学生/校区管理  http://localhost:${PORT}/user`);
  console.log(`  ➜  接口    http://localhost:${PORT}/api/health`);
  console.log(`  ➜  小程序  ${path.join(store.ROOT, 'miniprogram')}`);
  console.log(`  ➜  数据    ${store.DB_FILE}\n`);
});

/** 退出前同步落盘：进程正常退出、信号退出和致命异常都走这里，避免丢掉 debounce 窗口内的改动。 */
function flushAndExit(code) {
  try {
    store.flush();
  } catch (e) {
    console.error('[store] 退出前落盘失败', e.message);
  }
  process.exit(code);
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[server] 收到 ${signal || '退出信号'}：停止接收新请求，等待在途请求完成…`);
  // 停止后台定时任务，关停期间 /api/health 会返回 503
  clearInterval(sessionTimer);
  clearInterval(orphanTimer);
  clearInterval(orderTimer);
  let exited = false;
  const done = () => {
    if (exited) return;
    exited = true;
    clearTimeout(forceTimer);
    flushAndExit(0);
  };
  // 兜底：超时后强制断开剩余连接，保证不会卡死在退出流程里
  const forceTimer = setTimeout(() => {
    console.error(`[server] 等待 ${SHUTDOWN_TIMEOUT_MS}ms 后仍有连接未结束，强制关闭`);
    try {
      if (server.closeAllConnections) server.closeAllConnections();
    } catch (e) {}
    done();
  }, SHUTDOWN_TIMEOUT_MS);
  server.close(done);
  // 没有在途请求的空闲 keep-alive 连接直接关掉，不必等它自然超时
  try {
    if (server.closeIdleConnections) server.closeIdleConnections();
  } catch (e) {}
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// 兜底：任何未显式 flush 的 process.exit 也先写盘
process.on('exit', () => {
  try {
    store.flush();
  } catch (e) {}
});
// 未捕获异常后进程状态不可信，落盘后退出，避免继续服务并丢掉最后一批写入
process.on('uncaughtException', (e) => {
  console.error('[fatal]', e);
  flushAndExit(1);
});
process.on('unhandledRejection', (e) => {
  console.error('[fatal] unhandledRejection', e);
  flushAndExit(1);
});
