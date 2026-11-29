'use strict';
/**
 * 拾集 · 校园二手交易平台
 * 零依赖 Node HTTP 服务：主站 API + 静态资源 + 监控站接口
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./lib/store');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const MONITOR_PASSWORD = process.env.MONITOR_PASSWORD || 'sasu123456';
const STARTED_AT = Date.now();
const PUBLIC_DIR = path.join(store.ROOT, 'public');
const MONITOR_SESSIONS = new Map();
const SESSION_TTL = 12 * 3600 * 1000;
const REMEMBER_TTL = 30 * 24 * 3600 * 1000;

const db = () => store.db;

/* ------------------------------------------------------------------ 基础工具 */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function fail(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error('[api]', err);
  json(res, status, { error: err.message || '服务器开小差了' });
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function setCookie(res, name, value, maxAgeMs) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAgeMs != null) bits.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  const prev = res.getHeader('Set-Cookie');
  const list = prev ? (Array.isArray(prev) ? prev : [prev]) : [];
  list.push(bits.join('; '));
  res.setHeader('Set-Cookie', list);
}

function clearCookie(res, name) {
  setCookie(res, name, '', 0);
}

function readJSON(req, limit = 14 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, '内容太大了，请压缩图片后再试'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new HttpError(400, '请求数据格式有误'));
      }
    });
    req.on('error', reject);
  });
}

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const int = (v, min, max) => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
};

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, user) {
  const expected = Buffer.from(user.passwordHash, 'hex');
  const actual = Buffer.from(hashPassword(password, user.salt), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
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

/* ------------------------------------------------------------------ 序列化 */

const repOf = (u) => (u && u.repCount ? Number((u.repSum / u.repCount).toFixed(2)) : 0);

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    realName: u.realName,
    className: u.className,
    color: u.color,
    reputation: repOf(u),
    repCount: u.repCount || 0,
    joinedAt: u.createdAt,
  };
}

function pendingCountOf(itemId) {
  return db().applications.filter((a) => a.itemId === itemId && a.status === 'pending').length;
}

/** 某件商品下所有买家的售前咨询摘要（按最后一条消息倒序） */
function inquiriesOf(itemId) {
  const map = new Map();
  db().messages.forEach((m) => {
    if (m.itemId !== itemId || !m.buyerId || m.orderId) return;
    const prev = map.get(m.buyerId);
    if (!prev) {
      map.set(m.buyerId, { buyerId: m.buyerId, lastText: m.text, lastAt: m.createdAt, count: 1 });
    } else {
      prev.count += 1;
      if (m.createdAt >= prev.lastAt) {
        prev.lastText = m.text;
        prev.lastAt = m.createdAt;
      }
    }
  });
  return Array.from(map.values())
    .sort((a, b) => b.lastAt - a.lastAt)
    .map((x) => ({ ...x, buyer: publicUser(db().users.find((u) => u.id === x.buyerId)) }));
}

function itemView(item, viewer) {
  if (!item) return null;
  const seller = db().users.find((u) => u.id === item.sellerId);
  const favorite = !!viewer && db().favorites.some((f) => f.userId === viewer.id && f.itemId === item.id);
  let applied = null;
  if (viewer) {
    const own = db()
      .applications.filter((a) => a.itemId === item.id && a.buyerId === viewer.id)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (own) applied = { id: own.id, status: own.status, qty: own.qty, ack: own.ackBuyer };
  }
  const mine = !!viewer && viewer.id === item.sellerId;
  return {
    id: item.id,
    title: item.title,
    description: item.description,
    condition: item.condition,
    price: item.price,
    stock: item.stock,
    qty: item.qty,
    category: item.category,
    images: item.images,
    createdAt: item.createdAt,
    status: item.status,
    seller: publicUser(seller),
    favorite,
    applied,
    mine,
    pendingCount: mine ? pendingCountOf(item.id) : undefined,
    applyCount: db().applications.filter((a) => a.itemId === item.id).length,
  };
}

function appView(a) {
  const item = db().items.find((i) => i.id === a.itemId);
  const buyer = db().users.find((u) => u.id === a.buyerId);
  const seller = db().users.find((u) => u.id === a.sellerId);
  return {
    id: a.id,
    status: a.status,
    qty: a.qty,
    note: a.note,
    createdAt: a.createdAt,
    decidedAt: a.decidedAt || null,
    reason: a.reason || '',
    ack: !!a.ackBuyer,
    orderId: a.orderId || null,
    item: item
      ? { id: item.id, title: item.title, images: item.images, price: item.price, status: item.status, stock: item.stock, category: item.category }
      : { id: a.itemId, title: '商品已删除', images: [], price: 0, status: 'removed', stock: 0, category: '' },
    buyer: publicUser(buyer),
    seller: publicUser(seller),
  };
}

function orderView(o, viewer) {
  const item = db().items.find((i) => i.id === o.itemId);
  const buyer = db().users.find((u) => u.id === o.buyerId);
  const seller = db().users.find((u) => u.id === o.sellerId);
  const other = viewer && viewer.id === o.buyerId ? seller : buyer;
  const msgs = db().messages.filter((m) => m.orderId === o.id);
  const role = viewer && viewer.id === o.buyerId ? 'buyer' : 'seller';
  const myRating = viewer && o.rated ? o.rated[role] : null;
  const status = o.status || 'active';
  const statusText =
    status === 'completed' ? '已完成' : status === 'cancelled' ? '已取消' : '进行中';
  return {
    id: o.id,
    qty: o.qty,
    unitPrice: o.unitPrice,
    total: Number((o.unitPrice * o.qty).toFixed(2)),
    createdAt: o.createdAt,
    status,
    statusText,
    completedAt: o.completedAt || null,
    completedBy: o.completedBy || null,
    cancelledAt: o.cancelledAt || null,
    cancelledBy: o.cancelledBy || null,
    cancelReason: o.cancelReason || '',
    canConfirm: status === 'active' && !!viewer,
    canCancel: status === 'active' && !!viewer,
    canRate: status === 'completed' && !!viewer && !myRating,
    rated: !!myRating,
    myRating: myRating || 0,
    otherRated: !!(viewer && o.rated && o.rated[role === 'buyer' ? 'seller' : 'buyer']),
    item: item
      ? {
          id: item.id,
          title: item.title,
          images: item.images,
          price: item.price,
          category: item.category,
          condition: item.condition,
          status: item.status,
          stock: item.stock,
        }
      : { id: o.itemId, title: '商品已删除', images: [], price: 0, category: '', condition: 0, status: 'removed', stock: 0 },
    buyer: publicUser(buyer),
    seller: publicUser(seller),
    other: publicUser(other),
    role,
    lastMessage: msgs.length ? msgs[msgs.length - 1].text : '',
    messageCount: msgs.length,
  };
}

function messageView(m, viewer) {
  const from = db().users.find((u) => u.id === m.fromId);
  return {
    id: m.id,
    orderId: m.orderId || null,
    itemId: m.itemId || null,
    buyerId: m.buyerId || null,
    text: m.text || '',
    audio: m.audio || '',
    duration: m.duration || 0,
    at: m.createdAt,
    from: publicUser(from),
    mine: !!viewer && m.fromId === viewer.id,
  };
}

/* ------------------------------------------------------------------ 通知 / 日志 */

function notify(userId, type, text, extra) {
  const n = {
    id: 'n' + store.next('note'),
    userId,
    type,
    text,
    createdAt: Date.now(),
    read: false,
    ...(extra || {}),
  };
  db().notifications.unshift(n);
  if (db().notifications.length > 400) db().notifications.length = 400;
  store.save();
  return n;
}

function pushLog(type, actor, text) {
  const log = {
    id: 'l' + store.next('log'),
    at: Date.now(),
    type,
    actor: actor ? actor.username || String(actor) : 'system',
    text,
  };
  db().logs.unshift(log);
  if (db().logs.length > 50) db().logs.length = 50;
  store.save();
}

/* ------------------------------------------------------------------ 图片 / AI */

const IMAGE_RE = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/;

function saveDataURL(data) {
  const m = IMAGE_RE.exec(String(data || ''));
  if (!m) throw new HttpError(400, '只支持 png / jpg / webp 图片');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 6 * 1024 * 1024) throw new HttpError(413, '单张图片不能超过 6MB');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(store.UPLOAD_DIR, name), buf);
  return '/uploads/' + name;
}

/* 聊天语音：小程序录音后以 data:audio/...;base64 上传 */
const AUDIO_RE = /^data:audio\/(mpeg|mp3|mp4|m4a|aac|wav|x-wav|webm|ogg);base64,([A-Za-z0-9+/=\s]+)$/;
const AUDIO_EXT = {
  mpeg: 'mp3',
  mp3: 'mp3',
  mp4: 'm4a',
  m4a: 'm4a',
  aac: 'aac',
  wav: 'wav',
  'x-wav': 'wav',
  webm: 'webm',
  ogg: 'ogg',
};

function saveAudioDataURL(data) {
  const m = AUDIO_RE.exec(String(data || ''));
  if (!m) throw new HttpError(400, '语音数据无效');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw new HttpError(400, '语音数据为空');
  if (buf.length > 8 * 1024 * 1024) throw new HttpError(413, '一条语音不能超过 8MB');
  const ext = AUDIO_EXT[m[1]] || 'mp3';
  const name = `voice-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(store.UPLOAD_DIR, name), buf);
  return '/uploads/' + name;
}

const COND_DESC = {
  10: '全新未拆',
  9: '几乎全新',
  8: '成色很好，使用痕迹很少',
  7: '成色不错，有轻微使用痕迹',
  6: '有正常使用痕迹',
  5: '使用痕迹比较明显',
};

const COND_SHORT = { 10: '全新', 9: '几乎全新', 8: '九成新', 7: '七成新', 6: '六成新', 5: '五成新' };

const CATEGORY_PRICE = { 数码: 120, 书籍: 25, 服装: 45, 文具: 15, 生活: 30, 运动: 50, 乐器: 180, 其他: 20 };

/* ------------------------------------------------------------------ 内容安全 */
/* 校园集市只允许合规闲置。命中以下规则时不生成 AI 信息，也不允许发布。 */
const CONTENT_RULES = [
  { label: '代写、代考等学术作弊内容', re: /(代写|代考|替考|代上课|代签到|代刷课|代做作业|作业代写|论文代写|考试答案|四六级答案|作弊)/ },
  { label: '打架、约架或暴力内容', re: /(打架(?!子)|约架|斗殴|群架|打人|砍人|寻衅|伤人|威胁|恐吓|暴力)/ },
  { label: '管制刀具或危险器械', re: /(管制刀具|甩棍|电击器|电击棒|防狼喷雾|仿真枪|弓弩|匕首|开山刀|弹簧刀)/ },
  { label: '违禁品或违法交易', re: /(毒品|大麻|冰毒|违禁药|迷药|催情|假证|办证|假身份证|银行卡|手机卡(?!槽)|电话卡)/ },
  { label: '色情或低俗内容', re: /(色情|裸聊|约炮|卖淫|嫖娼|成人视频)/ },
];

function blockedHit(text) {
  const source = String(text || '');
  if (!source) return '';
  for (let i = 0; i < CONTENT_RULES.length; i += 1) {
    if (CONTENT_RULES[i].re.test(source)) return CONTENT_RULES[i].label;
  }
  return '';
}

function blockedResult(label) {
  const reason = label || '违规内容';
  return {
    ok: false,
    reason: 'blocked',
    blocked: true,
    error: `这个内容不能发布：${reason}。请换成合规的校园闲置。`,
    title: '',
    price: null,
    description: '',
  };
}

function assertListingAllowed(title, description) {
  const hit = blockedHit(`${title || ''} ${description || ''}`);
  if (hit) throw new HttpError(400, `这个内容不能发布：${hit}。请换成合规的校园闲置。`);
}

/** AI 不可用时的兜底：给出一份简短、只讲商品本身的名称/价格/描述 */
function fallbackListing(title, category, condition) {
  const c = Math.max(5, Math.min(10, Number(condition) || 8));
  const cat = category || '其他';
  const name = (title && String(title).trim()) || `${COND_SHORT[c]}${cat}闲置`;
  const base = CATEGORY_PRICE[cat] || 20;
  const price = Math.max(1, Math.round(base * (0.55 + c * 0.045)));
  const description = `${name}，成色 ${c}/10，${COND_DESC[c]}。实物如图，细节以照片为准。`;
  return { title: str(name, 60), price, description: str(description, 300) };
}

function parseModelJSON(text) {
  const cleaned = String(text || '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch (e) {
    return null;
  }
}

function trimDescription(text, max) {
  const value = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const end = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf('.'));
  return (end >= 30 ? cut.slice(0, end + 1) : cut) + (end >= 30 ? '' : '…');
}

function listingFromModel(text, fallback) {
  const obj = parseModelJSON(text);
  if (!obj) {
    // 模型没按 JSON 返回时，至少把文本当描述用
    const description = trimDescription(text, 90);
    return Object.assign({}, fallback, description ? { description } : {});
  }
  const title = str(obj.title, 30) || fallback.title;
  const priceNum = Number(obj.price);
  const price =
    Number.isFinite(priceNum) && priceNum > 0 && priceNum <= 99999
      ? Number(priceNum.toFixed(2))
      : fallback.price;
  const description = trimDescription(obj.description, 90) || fallback.description;
  return { title, price, description };
}

async function aiDescribe({ image, title, category, condition }) {
  const inputHit = blockedHit(title);
  if (inputHit) return blockedResult(inputHit);
  const s = db().settings;
  const fallback = fallbackListing(title, category, condition);
  if (!s.apiKey) return Object.assign({ ok: false, reason: 'unconfigured' }, fallback);

  const base = String(s.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
  const prompt = [
    '你是校园二手平台「拾集」的商品信息助手。看这张商品照片，直接输出一个 JSON 对象，不要输出任何其他文字。',
    'JSON 格式：{"title":"商品名称","price":价格数字,"description":"商品描述"}',
    title ? `卖家提供的名称（可参考）：${title}。` : '',
    category ? `分类：${category}。` : '',
    condition ? `卖家标注的新旧程度：${condition}/10。` : '',
    '标题：8~20 个字，写清品类；能看清品牌或型号就带上，看不清就不要猜。不要写“出”“便宜”“同学”这类词。',
    '价格：参考校园二手行情，用人民币数字，只写数字（整数或一位小数），不要带￥。',
    '描述：40~60 字，1~2 句话，只描述商品本身：是什么、成色、外观或功能上能看到的细节。',
    '不要复述“卖家标注 / 新旧程度 x/10”这类后台信息，不要写“图片中 / 照片里”，不要写使用建议或推荐语，不要面交、验货、催单、营销话术，不要 emoji，不要分点，不要编造。',
    '如果照片里没有可识别的商品，直接按分类和成色写通用描述，不要说明图片看不清、纯色背景或无法识别。',
    '内容安全：只有明确是上述违规内容时才输出 {"blocked":true,"reason":"学术作弊/暴力/危险器械/违禁品/色情"}；如果只是画面模糊、看不清或无法判断，不要 blocked，按可见部分正常输出。',
  ]
    .filter(Boolean)
    .join('\n');

  const body = {
    model: s.model || 'deepseek-chat',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ],
    max_tokens: 240,
    temperature: 0.3,
  };

  try {
    const r = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    const payload = await r.json().catch(() => null);
    if (!r.ok) throw new Error((payload && payload.error && payload.error.message) || 'HTTP ' + r.status);
    const text = ((payload && payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content) || '').trim();
    if (!text) throw new Error('模型返回了空内容');
    const parsed = parseModelJSON(text);
    if (parsed && parsed.blocked) {
      // 模型拒绝生成时用安全模板兜底，不用 blocked 硬拦：避免把模糊/特写照片误判成违规
      return Object.assign(
        { ok: false, reason: 'unclear', error: '图片不容易识别，已用模板生成，请自行修改' },
        fallback
      );
    }
    const listing = listingFromModel(text, fallback);
    const unclear =
      /(无法辨识|无法识别|看不出|图片为|照片为|纯色背景|没有商品|无法判断)/.test(listing.description) ||
      ['商品', '闲置物品', '物品'].indexOf(listing.title) >= 0;
    if (unclear) {
      return Object.assign(
        { ok: false, reason: 'unclear', error: '图片不容易识别，已用模板生成，请自行修改' },
        fallback
      );
    }
    const outputHit = blockedHit(`${listing.title} ${listing.description}`);
    if (outputHit) return blockedResult(outputHit);
    db().stats.aiCalls = (db().stats.aiCalls || 0) + 1;
    store.save();
    pushLog('ai', 'system', `AI 生成商品名称/价格/描述（${s.model || 'deepseek-chat'}）`);
    return Object.assign({ ok: true, model: s.model }, listing);
  } catch (e) {
    return Object.assign({ ok: false, reason: 'error', error: e.message }, fallback);
  }
}

/* ------------------------------------------------------------------ 搜索 */

function feedQuery(url, viewer) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const category = (url.searchParams.get('category') || '').trim();
  const sort = (url.searchParams.get('sort') || 'rep').trim();
  const sellerId = (url.searchParams.get('seller') || '').trim();
  const days = Number(url.searchParams.get('days') || 0);
  const minPrice = Number(url.searchParams.get('minPrice') || 0);
  const maxPrice = Number(url.searchParams.get('maxPrice') || 0);
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const pageSize = Math.min(30, Math.max(4, Number(url.searchParams.get('size') || 12)));

  let list = db().items.filter((i) => i.status === 'active');
  if (sellerId) list = list.filter((i) => i.sellerId === sellerId);
  if (category && category !== '全部') list = list.filter((i) => i.category === category);
  if (days > 0) {
    const from = Date.now() - days * 86400000;
    list = list.filter((i) => i.createdAt >= from);
  }
  if (minPrice > 0) list = list.filter((i) => i.price >= minPrice);
  if (maxPrice > 0) list = list.filter((i) => i.price <= maxPrice);
  if (q) {
    list = list.filter((i) => {
      const seller = db().users.find((u) => u.id === i.sellerId);
      return (
        i.title.toLowerCase().includes(q) ||
        (i.description || '').toLowerCase().includes(q) ||
        (i.category || '').toLowerCase().includes(q) ||
        (seller && (seller.realName.toLowerCase().includes(q) || seller.username.toLowerCase().includes(q)))
      );
    });
  }

  const sellerRep = (item) => {
    const u = db().users.find((x) => x.id === item.sellerId);
    return u ? repOf(u) : 0;
  };
  const applyCount = (item) => db().applications.filter((a) => a.itemId === item.id).length;
  if (sort === 'new') list.sort((a, b) => b.createdAt - a.createdAt);
  else if (sort === 'price-asc') list.sort((a, b) => a.price - b.price);
  else if (sort === 'price-desc') list.sort((a, b) => b.price - a.price);
  else if (sort === 'hot') list.sort((a, b) => applyCount(b) - applyCount(a) || b.createdAt - a.createdAt);
  else
    list.sort((a, b) => sellerRep(b) - sellerRep(a) || b.createdAt - a.createdAt);

  const total = list.length;
  const paged = list.slice((page - 1) * pageSize, page * pageSize);
  return {
    items: paged.map((i) => itemView(i, viewer)),
    total,
    page,
    pageSize,
    hasMore: page * pageSize < total,
    sort,
  };
}

/* ------------------------------------------------------------------ API 路由 */

async function api(req, res, url) {
  let m;
  const p = url.pathname.replace(/\/+$/, '') || '/api';
  const method = req.method;

  /* ---------- 公共 ---------- */
  if (p === '/api/health') return json(res, 200, { ok: true, service: 'campus-store', time: Date.now() });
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
    if (db().users.some((u) => u.username.toLowerCase() === username.toLowerCase()))
      throw new HttpError(409, '这个用户名已经被注册了');

    const salt = crypto.randomBytes(16).toString('hex');
    const colors = ['#188a5a', '#c9734b', '#3f6fa8', '#8a6bb5', '#b08b2e', '#4c8b7d'];
    const user = {
      id: 'u' + store.next('user'),
      username,
      realName,
      className,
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
    const token = crypto.randomBytes(24).toString('hex');
    const expires = Date.now() + SESSION_TTL;
    db().sessions[token] = {
      userId: user.id,
      createdAt: Date.now(),
      lastSeen: Date.now(),
      expires,
      ip: clientIp(req),
      ua: str(req.headers['user-agent'], 200),
      remember: false,
    };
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
    const token = crypto.randomBytes(24).toString('hex');
    const ttl = remember ? REMEMBER_TTL : SESSION_TTL;
    db().sessions[token] = {
      userId: user.id,
      createdAt: Date.now(),
      lastSeen: Date.now(),
      expires: Date.now() + ttl,
      ip: clientIp(req),
      ua: str(req.headers['user-agent'], 200),
      remember,
    };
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
    const cats = db().categories.map((name) => ({
      name,
      count: db().items.filter((i) => i.status === 'active' && i.category === name).length,
    }));
    return json(res, 200, {
      ...data,
      categories: ['全部', ...db().categories],
      catStats: cats,
      summary: {
        items: db().items.filter((i) => i.status === 'active').length,
        users: db().users.length,
        orders: db().orders.length,
        pending: db().applications.filter((a) => a.status === 'pending').length,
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
        sold: db().items.filter((i) => i.sellerId === u.id && i.status === 'soldout').length,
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
    const urlPath = saveDataURL(body.image);
    return json(res, 200, { ok: true, url: urlPath });
  }

  if (p === '/api/ai/describe' && method === 'POST') {
    const s = requireUser(req);
    const body = await readJSON(req);
    const image = String(body.image || '');
    if (!IMAGE_RE.test(image)) throw new HttpError(400, '图片数据无效');
    if (db().stats.aiUsedToday == null) db().stats.aiUsedToday = 0;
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
      status: 'active',
      rated: {},
    };
    db().orders.unshift(order);
    app.status = 'approved';
    app.decidedAt = Date.now();
    app.orderId = order.id;
    app.ackBuyer = false;

    db().applications.forEach((a) => {
      if (a.itemId === item.id && a.status === 'pending' && a.id !== app.id) {
        a.status = 'rejected';
        a.reason = '商品库存已被其他申请买完';
        a.decidedAt = Date.now();
        notify(a.buyerId, 'decision', `《${item.title}》的库存已被其他申请买完，你的申请自动关闭`, { link: 'applications' });
      }
    });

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
      messages: thread.map((x) => messageView(x, s.user)),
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
    const audio = wantsAudio ? saveAudioDataURL(body.audio) : '';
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
      messages: msgs.map((x) => messageView(x, s.user)),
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
    const audio = wantsAudio ? saveAudioDataURL(body.audio) : '';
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
    order.status = 'cancelled';
    order.cancelledAt = Date.now();
    order.cancelledBy = s.user.id;
    order.cancelReason = reason;
    const item = db().items.find((i) => i.id === order.itemId);
    if (item) {
      item.stock = Math.min(item.qty || 99, (item.stock || 0) + order.qty);
      if (item.status === 'soldout' && item.stock > 0) item.status = 'active';
    }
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
      link: 'orders',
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
        pending: db().applications.filter((a) => a.status === 'pending').length,
        orders: db().orders.length,
        messages: db().messages.length,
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
    const users = db().users.map((u) => ({
      id: u.id,
      username: u.username,
      realName: u.realName,
      className: u.className,
      color: u.color,
      createdAt: u.createdAt,
      password: u.passwordPlain || '',
      hasPassword: !!u.passwordPlain,
      online: activeUsers.has(u.id),
      items: db().items.filter((i) => i.sellerId === u.id).length,
      orders: db().orders.filter((o) => o.buyerId === u.id || o.sellerId === u.id).length,
      lastLogin: lastLogin.get(u.username) || null,
    }));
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

  if (p === '/api/monitor/settings' && method === 'GET') {
    requireMonitor(req);
    const s = db().settings;
    return json(res, 200, {
      apiKey: '',
      apiKeyMasked: maskKey(s.apiKey),
      baseUrl: s.baseUrl,
      model: s.model,
      configured: !!s.apiKey,
    });
  }

  if (p === '/api/monitor/settings' && method === 'POST') {
    requireMonitor(req);
    const body = await readJSON(req);
    const s = db().settings;
    if (body.clearKey) s.apiKey = '';
    else if (typeof body.apiKey === 'string' && body.apiKey.trim()) s.apiKey = body.apiKey.trim();
    if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) s.baseUrl = body.baseUrl.trim().replace(/\/+$/, '');
    if (typeof body.model === 'string' && body.model.trim()) s.model = body.model.trim();
    store.save();
    pushLog('settings', 'monitor', '更新了 DeepSeek API 配置');
    return json(res, 200, {
      ok: true,
      settings: {
        apiKey: '',
        apiKeyMasked: maskKey(s.apiKey),
        baseUrl: s.baseUrl,
        model: s.model,
        configured: !!s.apiKey,
      },
    });
  }

  throw new HttpError(404, '接口不存在');
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '••••';
  return key.slice(0, 4) + '••••' + key.slice(-4);
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

/* ------------------------------------------------------------------ 静态文件 */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
};

function sendFile(res, absPath, ext) {
  fs.readFile(absPath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    const isHtml = ext === '.html';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': buf.length,
      'Cache-Control': isHtml ? 'no-store' : 'public, max-age=120',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(buf);
  });
}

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

setInterval(() => {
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

server.listen(PORT, HOST, () => {
  console.log(`\n  拾集 · 校园二手集市 API`);
  console.log(`  ➜  状态页  http://localhost:${PORT}/`);
  console.log(`  ➜  接口    http://localhost:${PORT}/api/health`);
  console.log(`  ➜  小程序  ${path.join(store.ROOT, 'miniprogram')}`);
  console.log(`  ➜  数据    ${store.DB_FILE}\n`);
});

function shutdown() {
  try {
    store.flush();
  } catch (e) {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (e) => console.error('[fatal]', e));
