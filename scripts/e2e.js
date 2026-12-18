#!/usr/bin/env node
'use strict';
/**
 * 端到端回归：起一个「临时数据目录」的服务端，把小程序 / 管理后台会用到的接口按真实流程跑一遍。
 *
 * 安全约定：
 * - DATA_DIR 强制指向系统临时目录，脚本拒绝在项目的 data/ 上运行；
 * - 端口随机，跑完（或 Ctrl+C）自动杀进程、删临时目录；
 * - 想保留现场排查：KEEP=1 npm run test:e2e
 *
 * 用法：npm run test:e2e
 */
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PROJECT_DATA = path.join(ROOT, 'data');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

if (path.resolve(DATA_DIR) === path.resolve(PROJECT_DATA)) {
  console.error('拒绝在项目 data/ 目录上跑测试');
  process.exit(1);
}

const MONITOR_PASSWORD = 'e2e-monitor-pass';
const PASS = 'Aa123456';
const CAMPUS_CODE = '1234';
const CAMPUS_PASSWORD = '5678';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const THUMB = 'data:image/jpeg;base64,' + Buffer.from('fake-thumb-jpeg-for-e2e').toString('base64');

let BASE = '';
let server = null;

/* ---------------------------------------------------------------- 断言 */

let passed = 0;
const failures = [];
let groupName = '';

function group(name) {
  groupName = name;
  console.log('\n■ ' + name);
}

async function t(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ✓ ' + name);
  } catch (e) {
    failures.push({ group: groupName, name, error: e.message });
    console.log('  ✗ ' + name + '\n      ' + e.message);
  }
}

function ok(cond, msg) {
  if (!cond) throw new Error(msg || '断言失败');
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error((msg ? msg + '：' : '') + '期望 ' + b + '，实际 ' + a);
}
function inc(list, value, msg) {
  ok(Array.isArray(list), (msg || '') + ' 不是数组');
  ok(list.includes(value), (msg || '') + ' 缺少 ' + value);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- HTTP */

const cookieJar = new Map();

function cookieHeader() {
  return [...cookieJar.entries()].map(([k, v]) => k + '=' + v).join('; ');
}

async function call(method, p, opts = {}) {
  const headers = Object.assign({}, opts.headers);
  if (opts.token) {
    headers['x-client'] = 'miniprogram';
    headers['x-session-token'] = opts.token;
  }
  if (opts.monitorToken) headers['x-monitor-token'] = opts.monitorToken;
  if (opts.cookie && cookieJar.size) headers.Cookie = cookieHeader();

  let body;
  if (opts.form) {
    body = opts.form;
  } else if (opts.raw !== undefined) {
    body = opts.raw;
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(BASE + p, { method, headers, body, redirect: 'manual' });
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  setCookies.forEach((raw) => {
    const pair = raw.split(';')[0];
    const i = pair.indexOf('=');
    if (i > 0) cookieJar.set(pair.slice(0, i), pair.slice(i + 1));
  });

  const type = res.headers.get('content-type') || '';
  let data = null;
  if (type.includes('application/json')) data = await res.json().catch(() => null);
  else data = await res.text();
  return { status: res.status, data, headers: res.headers };
}

const get = (p, o) => call('GET', p, o);
const post = (p, o) => call('POST', p, o);
const patch = (p, o) => call('PATCH', p, o);
const del = (p, o) => call('DELETE', p, o);

/* ---------------------------------------------------------------- 启动 */

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await freePort();
  BASE = 'http://127.0.0.1:' + port;
  const env = Object.assign({}, process.env, {
    DATA_DIR,
    PORT: String(port),
    HOST: '127.0.0.1',
    MONITOR_PASSWORD,
    CAMPUS_CODE,
    CAMPUS_PASSWORD,
    WX_APPID: '',
    WX_SECRET: '',
  });
  server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));

  for (let i = 0; i < 120; i += 1) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return;
    } catch (e) {
      /* 还没起来 */
    }
    await sleep(100);
  }
  throw new Error('服务端 12s 内没起来：\n' + log);
}

function stopServer() {
  if (server && !server.killed) {
    try {
      server.kill('SIGTERM');
    } catch (e) {
      /* ignore */
    }
    server = null;
  }
}

/* ---------------------------------------------------------------- 数据准备 */

const users = {};

async function register(key, payload) {
  const r = await post('/api/register', {
    body: Object.assign({ password: PASS, password2: PASS, campusCode: CAMPUS_CODE, campusPassword: CAMPUS_PASSWORD }, payload),
    headers: { 'x-client': 'miniprogram' },
  });
  ok(r.status === 201, key + ' 注册失败：' + r.status + ' ' + JSON.stringify(r.data));
  users[key] = { id: r.data.user.id, token: r.data.sessionToken, username: payload.username };
  return users[key];
}

/* ---------------------------------------------------------------- 主流程 */

async function main() {
  await startServer();

  /* ---------------- 0. 静态资源 / 基础 ---------------- */
  group('0. 服务与静态资源');

  await t('GET /api/health 返回 ok', async () => {
    const r = await get('/api/health');
    eq(r.status, 200);
    eq(r.data.ok, true);
    eq(r.data.service, 'campus-store');
    ok(r.data.checks && r.data.checks.db.ok === true, '健康检查应包含 db.ok');
    ok(r.data.checks && r.data.checks.disk.ok === true, '健康检查应包含 disk.ok');
    ok(typeof r.data.checks.disk.freeBytes === 'number', '健康检查应返回磁盘余量');
    eq(r.data.checks.ai.configured, false);
  });

  await t('GET /api/health/live 存活探针 200', async () => {
    const r = await get('/api/health/live');
    eq(r.status, 200);
    eq(r.data.ok, true);
    ok(typeof r.data.uptime === 'number', '应返回 uptime');
  });

  await t('GET /api/categories 含「全部」和默认分类', async () => {
    const r = await get('/api/categories');
    eq(r.status, 200);
    ok(r.data.categories[0] === '全部', '第一项应是「全部」');
    ['数码', '书籍', '服装', '文具', '生活', '运动', '乐器', '其他'].forEach((c) => inc(r.data.categories, c, '分类'));
  });

  await t('根路径状态页 200', async () => {
    const r = await get('/');
    eq(r.status, 200);
    ok(String(r.data).includes('拾集'), '状态页缺少品牌名');
  });

  await t('HEAD / 200', async () => {
    const r = await call('HEAD', '/');
    eq(r.status, 200);
  });

  await t('/admin 200 且是管理后台', async () => {
    const r = await get('/admin');
    eq(r.status, 200);
    ok(String(r.data).includes('管理后台'), 'admin.html 内容不对');
  });

  await t('/monitor 302 跳到 /admin', async () => {
    const r = await get('/monitor');
    eq(r.status, 302);
    eq(r.headers.get('location'), '/admin');
  });

  await t('未知接口 404 JSON', async () => {
    const r = await get('/api/not-exist');
    eq(r.status, 404);
    ok(r.data && r.data.error, '应返回 error 字段');
  });

  await t('未知页面 404 HTML', async () => {
    const r = await get('/no-such-page');
    eq(r.status, 404);
    ok(String(r.data).includes('404'), '404 页面内容不对');
  });

  /* ---------------- 1. 注册 / 登录 / 会话 ---------------- */
  group('1. 注册 / 登录 / 会话');

  await t('注册校验：姓名太短', async () => {
    const r = await post('/api/register', { body: { realName: '张', username: 'e2e_x1', className: '1 班', password: PASS, password2: PASS } });
    eq(r.status, 400);
  });

  await t('注册校验：用户名不合法', async () => {
    const r = await post('/api/register', { body: { realName: '张三', username: 'a', className: '1 班', password: PASS, password2: PASS } });
    eq(r.status, 400);
  });

  await t('注册校验：密码太短', async () => {
    const r = await post('/api/register', { body: { realName: '张三', username: 'e2e_x2', className: '1 班', password: '123', password2: '123' } });
    eq(r.status, 400);
  });

  await t('注册校验：两次密码不一致', async () => {
    const r = await post('/api/register', { body: { realName: '张三', username: 'e2e_x3', className: '1 班', password: PASS, password2: PASS + 'x' } });
    eq(r.status, 400);
  });

  await t('注册校验：缺班级', async () => {
    const r = await post('/api/register', { body: { realName: '张三', username: 'e2e_x4', className: '', password: PASS, password2: PASS } });
    eq(r.status, 400);
  });

  await t('注册校验：缺校区码 400', async () => {
    const r = await post('/api/register', { body: { realName: '张三', username: 'e2e_x5', className: '1 班', password: PASS, password2: PASS, campusPassword: CAMPUS_PASSWORD } });
    eq(r.status, 400);
  });

  await t('注册校验：校区码不是 4 位数字 400', async () => {
    const r = await post('/api/register', { body: { realName: '张三', username: 'e2e_x6', className: '1 班', password: PASS, password2: PASS, campusCode: '12a', campusPassword: CAMPUS_PASSWORD } });
    eq(r.status, 400);
  });

  await t('注册校验：校区码或校区密码错误 403', async () => {
    const r = await post('/api/register', { body: { realName: '张三', username: 'e2e_x7', className: '1 班', password: PASS, password2: PASS, campusCode: CAMPUS_CODE, campusPassword: '0000' } });
    eq(r.status, 403);
  });

  await t('注册成功（卖家，小程序模式下发 sessionToken）', async () => {
    const u = await register('seller', { realName: '测试卖家', username: 'e2e_seller', className: '计算机 2301' });
    ok(u.token && u.token.length > 20, '应下发 sessionToken');
    eq(u.username, 'e2e_seller');
  });

  await t('重复用户名 409', async () => {
    const r = await post('/api/register', { body: { realName: '测试卖家', username: 'E2E_SELLER', className: '计算机 2301', password: PASS, password2: PASS, campusCode: CAMPUS_CODE, campusPassword: CAMPUS_PASSWORD } });
    eq(r.status, 409);
  });

  await t('注册买家 A / B', async () => {
    await register('buyer', { realName: '测试买家', username: 'e2e_buyer', className: '软件 2302' });
    await register('buyer2', { realName: '测试买家二', username: 'e2e_buyer2', className: '设计 2303' });
  });

  await t('错误密码登录 401', async () => {
    const r = await post('/api/login', { body: { username: 'e2e_buyer', password: 'wrong-pass' } });
    eq(r.status, 401);
  });

  await t('正确密码登录 + remember', async () => {
    const r = await post('/api/login', { body: { username: 'e2e_buyer', password: PASS, remember: true }, headers: { 'x-client': 'miniprogram' } });
    eq(r.status, 200);
    eq(r.data.remember, true);
    ok(r.data.sessionToken, '应下发 sessionToken');
    users.buyer.token = r.data.sessionToken;
  });

  await t('GET /api/me 带 token 返回用户', async () => {
    const r = await get('/api/me', { token: users.seller.token });
    eq(r.status, 200);
    eq(r.data.user.username, 'e2e_seller');
  });

  await t('GET /api/me 未登录返回 user:null', async () => {
    const r = await get('/api/me');
    eq(r.status, 200);
    eq(r.data.user, null);
  });

  await t('未登录访问受保护接口 401', async () => {
    for (const p of ['/api/notifications', '/api/favorites', '/api/mine/orders']) {
      const r = await get(p);
      eq(r.status, 401, p);
    }
    const r2 = await post('/api/items', { body: { title: 'x' } });
    eq(r2.status, 401);
  });

  await t('网页模式登录只给 Cookie，不给 sessionToken', async () => {
    const r = await post('/api/login', { body: { username: 'e2e_buyer2', password: PASS } });
    eq(r.status, 200);
    eq(r.data.sessionToken, undefined);
    const me = await get('/api/me', { cookie: true });
    eq(me.data.user && me.data.user.username, 'e2e_buyer2');
  });

  /* ---------------- 2. 上传 ---------------- */
  group('2. 图片 / 语音上传');

  let imageUrl = '';
  await t('未登录上传 401', async () => {
    const r = await post('/api/upload', { body: { image: PNG } });
    eq(r.status, 401);
  });

  await t('上传非图片 dataURL 400', async () => {
    const r = await post('/api/upload', { body: { image: 'data:text/plain;base64,aGVsbG8=' }, token: users.seller.token });
    eq(r.status, 400);
  });

  let thumbUrl = '';
  await t('上传 PNG（带缩略图）成功并返回 /uploads 地址', async () => {
    const r = await post('/api/upload', { body: { image: PNG, thumb: THUMB }, token: users.seller.token });
    eq(r.status, 200);
    ok(/^\/uploads\/[A-Za-z0-9._-]+\.png$/.test(r.data.url), '地址不对：' + r.data.url);
    ok(/^\/uploads\/([A-Za-z0-9._-]+)\.thumb\.jpg$/.test(r.data.thumb), '缩略图地址不对：' + r.data.thumb);
    ok(r.data.thumb.indexOf(r.data.url.replace(/\.png$/, '')) === 0, '缩略图应与原图同名派生');
    imageUrl = r.data.url;
    thumbUrl = r.data.thumb;
  });

  await t('上传后的图片能静态访问且 Content-Type 正确', async () => {
    const r = await get(imageUrl);
    eq(r.status, 200);
    ok((r.headers.get('content-type') || '').includes('image/png'), 'Content-Type 不对');
  });

  await t('缩略图可静态访问且 Content-Type 为 image/jpeg', async () => {
    const r = await get(thumbUrl);
    eq(r.status, 200);
    ok((r.headers.get('content-type') || '').includes('image/jpeg'), 'Content-Type 不对');
  });

  await t('非法缩略图 400，且不会留下原图孤儿之外的副作用', async () => {
    const r = await post('/api/upload', { body: { image: PNG, thumb: 'data:text/plain;base64,aGVsbG8=' }, token: users.seller.token });
    eq(r.status, 400);
  });

  await t('非 JPEG 缩略图被忽略：上传仍成功并回退原图地址', async () => {
    const r = await post('/api/upload', { body: { image: PNG, thumb: PNG }, token: users.seller.token });
    eq(r.status, 200);
    eq(r.data.thumb, r.data.url, '非 JPEG 缩略图不应另存');
    ok(/\.png$/.test(r.data.url), '原图地址不对');
  });

  await t('/uploads 目录穿越被拦截', async () => {
    const r = await get('/uploads/..%2F..%2Fdata%2Fdb.json');
    eq(r.status, 404);
  });

  let voiceUrl = '';
  await t('上传语音（multipart）成功', async () => {
    const buf = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 1)]);
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'audio/mpeg' }), 'voice.mp3');
    const r = await post('/api/upload/voice', { form, token: users.seller.token });
    eq(r.status, 200);
    ok(/^\/uploads\/[A-Za-z0-9._-]+\.mp3$/.test(r.data.url), '语音地址不对：' + JSON.stringify(r.data));
    voiceUrl = r.data.url;
  });

  await t('上传空语音 400', async () => {
    const r = await post('/api/upload/voice', { form: new FormData(), token: users.seller.token });
    eq(r.status, 400);
  });

  /* ---------------- 3. 发布 / 集市 ---------------- */
  group('3. 发布商品 / 集市列表');

  const item = {};
  await t('发布校验：缺标题 / 缺描述 / 成色越界 / 价格错误 / 分类不存在 / 无图', async () => {
    const base = { title: '测试商品', description: '一句描述', condition: 9, qty: 1, price: 10, category: '书籍', images: [imageUrl] };
    const cases = [
      [{ ...base, title: '' }, '缺标题'],
      [{ ...base, description: '' }, '缺描述'],
      [{ ...base, condition: 3 }, '成色过低'],
      [{ ...base, condition: 12 }, '成色过高'],
      [{ ...base, price: 0 }, '价格为 0'],
      [{ ...base, price: -1 }, '负价格'],
      [{ ...base, category: '不存在的分类' }, '分类不存在'],
      [{ ...base, images: [] }, '没有图片'],
      [{ ...base, images: ['https://evil.example/x.png'] }, '外链图片'],
    ];
    for (const [body, label] of cases) {
      const r = await post('/api/items', { body, token: users.seller.token });
      eq(r.status, 400, label);
    }
  });

  await t('发布违规内容 400', async () => {
    const cases = [
      ['代写作业', '需要代写', '学术作弊'],
      ['全新扑克牌', '一副未拆封', '赌博物品'],
      ['骰子筹码套装', '桌游配件齐全', '赌具'],
      ['1:1 合金枪模型', '可拆卸的步枪模型，带枪托', '枪支模型'],
      ['木质长枪模型', '外观完整，适合收藏', '枪支模型'],
      ['出闲置现金', '百元现钞若干', '现金'],
      ['美元纸币', '全新连号，可换汇', '外币'],
    ];
    for (const [title, description, label] of cases) {
      const r = await post('/api/items', {
        body: { title, description, condition: 9, qty: 1, price: 10, category: '其他', images: [imageUrl] },
        token: users.seller.token,
      });
      eq(r.status, 400, label);
      ok(/不能发布/.test(r.data.error || ''), label + ' 错误提示不对');
    }
  });

  await t('常见生活用品不会被误拦（水枪 / 手枪钻 / 麻将凉席）', async () => {
    for (const title of ['儿童水枪', '手枪钻', '麻将凉席']) {
      const r = await post('/api/ai/describe', {
        body: { image: PNG, title, category: '其他', condition: 8 },
        token: users.seller.token,
      });
      eq(r.status, 200, title);
      ok(!r.data.blocked, title + ' 不应被内容安全拦截');
    }
  });

  await t('发布商品 A（书籍 / 库存 2 / 30 元）', async () => {
    const r = await post('/api/items', {
      body: { title: '高等数学 第七版 教材', description: '九成新，无笔记', condition: 9, qty: 2, price: 30, category: '书籍', images: [imageUrl] },
      token: users.seller.token,
    });
    eq(r.status, 201);
    item.A = r.data.item;
    eq(item.A.stock, 2);
    eq(item.A.price, 30);
    eq(item.A.mine, true);
    eq(item.A.seller.id, users.seller.id);
  });

  await t('发布商品 B（文具 / 库存 1 / 9.9 元）', async () => {
    const r = await post('/api/items', {
      body: { title: '斑马中性笔 一盒', description: '全新未拆', condition: 10, qty: 1, price: 9.9, category: '文具', images: [imageUrl] },
      token: users.seller.token,
    });
    eq(r.status, 201);
    item.B = r.data.item;
  });

  await t('发布商品 C（数码 / 99 元）', async () => {
    const r = await post('/api/items', {
      body: { title: '测试耳机 无线', description: '功能正常，只有轻微使用痕迹', condition: 8, qty: 3, price: 99, category: '数码', images: [imageUrl] },
      token: users.seller.token,
    });
    eq(r.status, 201);
    item.C = r.data.item;
  });

  await t('商品详情 200 / 不存在 404', async () => {
    const r = await get('/api/items/' + item.A.id);
    eq(r.status, 200);
    eq(r.data.item.title, '高等数学 第七版 教材');
    ok(r.data.sellerCard && r.data.sellerCard.username === 'e2e_seller', '卖家卡片不对');
    const r2 = await get('/api/items/i999999');
    eq(r2.status, 404);
  });

  await t('集市列表：总数与分类统计', async () => {
    const r = await get('/api/feed');
    eq(r.status, 200);
    eq(r.data.total, 3);
    eq(r.data.summary.items, 3);
    const book = (r.data.catStats || []).find((c) => c.name === '书籍');
    eq(book && book.count, 1);
    eq(r.data.items[0].coverThumb, thumbUrl, '列表应返回缩略图地址');
    eq(r.data.page, 1);
  });

  await t('集市筛选：分类 / 搜索 / 价格 / 时间 / 排序', async () => {
    let r = await get('/api/feed?category=' + encodeURIComponent('数码'));
    eq(r.data.total, 1);
    eq(r.data.items[0].id, item.C.id);

    r = await get('/api/feed?q=' + encodeURIComponent('耳机'));
    eq(r.data.total, 1);

    r = await get('/api/feed?q=' + encodeURIComponent('测试卖家'));
    eq(r.data.total, 3, '按卖家姓名搜应该命中 3 件');

    r = await get('/api/feed?minPrice=50');
    eq(r.data.total, 1);
    eq(r.data.items[0].id, item.C.id);

    r = await get('/api/feed?maxPrice=20');
    eq(r.data.total, 1);
    eq(r.data.items[0].id, item.B.id);

    r = await get('/api/feed?days=1');
    eq(r.data.total, 3);

    r = await get('/api/feed?days=9999&minPrice=99999');
    eq(r.data.total, 0);

    r = await get('/api/feed?sort=price-asc');
    eq(r.data.items.map((i) => i.price), [9.9, 30, 99]);

    r = await get('/api/feed?sort=price-desc');
    eq(r.data.items.map((i) => i.price), [99, 30, 9.9]);
  });

  await t('集市分页：size 夹在 4~30，page 越界为空', async () => {
    let r = await get('/api/feed?size=1');
    eq(r.data.pageSize, 4);
    r = await get('/api/feed?size=999');
    eq(r.data.pageSize, 30);
    r = await get('/api/feed?size=2&page=2');
    eq(r.data.pageSize, 4);
    eq(r.data.items.length, 0);
    eq(r.data.hasMore, false);
    r = await get('/api/feed?page=99');
    eq(r.data.total, 3);
    eq(r.data.items.length, 0);
  });

  await t('同学主页：商品与统计', async () => {
    const r = await get('/api/users/' + users.seller.id);
    eq(r.status, 200);
    eq(r.data.stats.listed, 3);
    eq(r.data.items.length, 3);
    const r2 = await get('/api/users/u999999');
    eq(r2.status, 404);
  });

  await t('信誉排行榜可访问且按信誉排序', async () => {
    const r = await get('/api/leaderboard');
    eq(r.status, 200);
    ok(Array.isArray(r.data.users) && r.data.users.length === 3, '应有 3 位同学');
    eq(r.data.users[0].rank, 1);
  });

  await t('编辑商品：改价 / 改库存 / 非本人 403', async () => {
    const r = await patch('/api/items/' + item.C.id, { body: { price: 88, stock: 2 }, token: users.seller.token });
    eq(r.status, 200);
    eq(r.data.item.price, 88);
    eq(r.data.item.stock, 2);
    const r2 = await patch('/api/items/' + item.C.id, { body: { price: 1 }, token: users.buyer.token });
    eq(r2.status, 403);
  });

  /* ---------------- 4. 收藏 / 咨询 ---------------- */
  group('4. 收藏 / 售前咨询');

  await t('收藏：加 / 取消 / 列表', async () => {
    let r = await post('/api/favorites/' + item.B.id, { token: users.buyer.token });
    eq(r.status, 200);
    eq(r.data.favorite, true);
    r = await get('/api/favorites', { token: users.buyer.token });
    eq(r.data.count, 1);
    eq(r.data.items[0].id, item.B.id);
    r = await post('/api/favorites/' + item.B.id, { token: users.buyer.token });
    eq(r.data.favorite, false);
    r = await get('/api/favorites', { token: users.buyer.token });
    eq(r.data.count, 0);
    r = await post('/api/favorites/i999999', { token: users.buyer.token });
    eq(r.status, 404);
  });

  await t('售前咨询：买家发消息，卖家按 peer 查看', async () => {
    let r = await get('/api/chat/item/' + item.A.id, { token: users.buyer.token });
    eq(r.status, 200);
    eq(r.data.mode, 'item');
    eq(r.data.role, 'buyer');

    r = await post('/api/chat/item/' + item.A.id, { body: { text: '同学，这本还在吗？' }, token: users.buyer.token });
    eq(r.status, 201);
    ok(r.data.message.id, '应返回消息 id');

    r = await get('/api/chat/item/' + item.A.id + '?peer=' + users.buyer.id, { token: users.seller.token });
    eq(r.status, 200);
    ok(r.data.messages.length >= 1, '卖家应看到买家消息');

    r = await get('/api/chat/item/' + item.A.id, { token: users.seller.token });
    eq(r.status, 400, '卖家不带 peer 应 400');
  });

  await t('售前咨询：空消息 400 / 不存在商品 404 / 语音消息', async () => {
    let r = await post('/api/chat/item/' + item.A.id, { body: { text: '   ' }, token: users.buyer.token });
    eq(r.status, 400);
    r = await post('/api/chat/item/i999999', { body: { text: 'hi' }, token: users.buyer.token });
    eq(r.status, 404);
    r = await post('/api/chat/item/' + item.A.id, { body: { audio: voiceUrl, duration: 3 }, token: users.buyer.token });
    eq(r.status, 201);
    eq(r.data.message.audio, voiceUrl);
    eq(r.data.message.duration, 3);
  });

  /* ---------------- 5. 申请 / 审批 / 订单 ---------------- */
  group('5. 申请 / 审批 / 订单 / 评价');

  let app1 = null;
  let app3 = null;
  let order1 = null;
  let order2 = null;

  await t('申请校验：自己的商品 400 / 超库存 409', async () => {
    let r = await post('/api/applications', { body: { itemId: item.A.id, qty: 1 }, token: users.seller.token });
    eq(r.status, 400);
    r = await post('/api/applications', { body: { itemId: item.A.id, qty: 3 }, token: users.buyer.token });
    eq(r.status, 409);
  });

  await t('买家 A 申请商品 A', async () => {
    const r = await post('/api/applications', { body: { itemId: item.A.id, qty: 1, note: '明天下午可以面交' }, token: users.buyer.token });
    eq(r.status, 201);
    app1 = r.data.application;
    eq(app1.status, 'pending');
  });

  await t('重复申请 409', async () => {
    const r = await post('/api/applications', { body: { itemId: item.A.id, qty: 1 }, token: users.buyer.token });
    eq(r.status, 409);
  });

  await t('买家 B 申请商品 A ×2', async () => {
    const r = await post('/api/applications', { body: { itemId: item.A.id, qty: 2 }, token: users.buyer2.token });
    eq(r.status, 201);
    app3 = r.data.application;
  });

  await t('非卖家处理申请 403；未知动作 400', async () => {
    let r = await post('/api/applications/' + app1.id + '/decide', { body: { action: 'approve' }, token: users.buyer.token });
    eq(r.status, 403);
    r = await post('/api/applications/' + app1.id + '/decide', { body: { action: 'what' }, token: users.seller.token });
    eq(r.status, 400);
  });

  await t('卖家同意 A 的申请 → 生成订单、扣库存', async () => {
    const r = await post('/api/applications/' + app1.id + '/decide', { body: { action: 'approve' }, token: users.seller.token });
    eq(r.status, 200);
    ok(r.data.order && r.data.order.id, '应返回订单');
    order1 = r.data.order;
    eq(order1.qty, 1);
    eq(order1.unitPrice, 30);
    const detail = await get('/api/items/' + item.A.id);
    eq(detail.data.item.stock, 1, 'A 库存应剩 1');
    eq(detail.data.item.status, 'active');
  });

  await t('重复处理同一条申请 409', async () => {
    const r = await post('/api/applications/' + app1.id + '/decide', { body: { action: 'approve' }, token: users.seller.token });
    eq(r.status, 409);
  });

  await t('买家 B 撤回申请 → 之后可重新申请', async () => {
    let r = await post('/api/applications/' + app3.id + '/withdraw', { token: users.buyer2.token });
    eq(r.status, 200);
    r = await post('/api/applications', { body: { itemId: item.A.id, qty: 3 }, token: users.buyer2.token });
    eq(r.status, 409, '库存只剩 1');
    r = await post('/api/applications', { body: { itemId: item.A.id, qty: 1 }, token: users.buyer2.token });
    eq(r.status, 201);
    app3 = r.data.application;
  });

  await t('卖家拒绝申请并附理由', async () => {
    const r = await post('/api/applications/' + app3.id + '/decide', { body: { action: 'reject', reason: '已经有人定了' }, token: users.seller.token });
    eq(r.status, 200);
    eq(r.data.application.status, 'rejected');
  });

  await t('我的申请 / 我的购买 / 我的生意', async () => {
    let r = await get('/api/mine/applications', { token: users.buyer.token });
    eq(r.status, 200);
    ok(r.data.applications.some((a) => a.id === app1.id), '买家 A 应看到自己的申请');
    r = await get('/api/mine/orders', { token: users.buyer.token });
    eq(r.status, 200);
    eq(r.data.orders.length, 1);
    r = await get('/api/mine/sales', { token: users.seller.token });
    eq(r.status, 200);
    const saleA = r.data.sales.find((s) => s.item.id === item.A.id);
    ok(saleA && saleA.orders.length >= 1 && saleA.applications.length >= 2, '生意页数据不对');
  });

  await t('订单会话：成员可聊，外人 403', async () => {
    let r = await get('/api/chat/' + order1.id, { token: users.buyer.token });
    eq(r.status, 200);
    ok(r.data.order && r.data.order.id === order1.id, '订单信息不对');
    r = await post('/api/chat/' + order1.id, { body: { text: '明天三点图书馆门口可以吗' }, token: users.buyer.token });
    eq(r.status, 201);
    r = await post('/api/chat/' + order1.id, { body: { text: '可以' }, token: users.seller.token });
    eq(r.status, 201);
    r = await get('/api/chat/' + order1.id, { token: users.buyer.token });
    ok(r.data.messages.length >= 2, '应有 2 条以上消息');
    r = await get('/api/chat/' + order1.id, { token: users.buyer2.token });
    eq(r.status, 403);
  });

  await t('未完成订单不能评价 409', async () => {
    const r = await post('/api/orders/' + order1.id + '/rate', { body: { score: 5 }, token: users.buyer.token });
    eq(r.status, 409);
  });

  await t('确认面交完成 → 双方评价 → 信誉分累计', async () => {
    let r = await post('/api/orders/' + order1.id + '/confirm', { token: users.buyer.token });
    eq(r.status, 200);
    eq(r.data.order.status, 'completed');

    r = await post('/api/orders/' + order1.id + '/rate', { body: { score: 5, comment: '书很新，人也准时' }, token: users.buyer.token });
    eq(r.status, 200);
    eq(r.data.reputation, 5);
    eq(r.data.repCount, 1);

    r = await post('/api/orders/' + order1.id + '/rate', { body: { score: 1 }, token: users.buyer.token });
    eq(r.status, 409, '同一人不能重复评价');

    r = await post('/api/orders/' + order1.id + '/rate', { body: { score: 4, comment: '爽快' }, token: users.seller.token });
    eq(r.status, 200);

    const u = await get('/api/users/' + users.seller.id);
    eq(u.data.stats.reviews, 1);
    eq(u.data.reviews.length, 1);
    eq(u.data.reviews[0].score, 5);
    eq(u.data.reviews[0].rater.username, 'e2e_buyer');

    const lb = await get('/api/leaderboard');
    eq(lb.data.users[0].id, users.seller.id);
    eq(lb.data.users[0].reputation, 5);
  });

  await t('订单取消：库存回滚、状态恢复在架', async () => {
    let r = await post('/api/applications', { body: { itemId: item.B.id, qty: 1 }, token: users.buyer2.token });
    eq(r.status, 201);
    const appB = r.data.application;
    r = await post('/api/applications/' + appB.id + '/decide', { body: { action: 'approve' }, token: users.seller.token });
    eq(r.status, 200);
    order2 = r.data.order;

    let detail = await get('/api/items/' + item.B.id);
    eq(detail.data.item.stock, 0);
    eq(detail.data.item.status, 'soldout');

    r = await post('/api/orders/' + order2.id + '/cancel', { body: { reason: '临时有事' }, token: users.buyer2.token });
    eq(r.status, 200);
    detail = await get('/api/items/' + item.B.id);
    eq(detail.data.item.stock, 1, '库存应回滚');
    eq(detail.data.item.status, 'active');

    r = await post('/api/orders/' + order2.id + '/confirm', { token: users.buyer2.token });
    eq(r.status, 409, '已取消的订单不能再确认');
  });

  await t('已售罄商品不能申请', async () => {
    let r = await post('/api/applications', { body: { itemId: item.C.id, qty: 1 }, token: users.buyer.token });
    eq(r.status, 201);
    const appC = r.data.application;
    r = await post('/api/applications/' + appC.id + '/decide', { body: { action: 'approve' }, token: users.seller.token });
    eq(r.status, 200);
    // C 库存 2，买 1 还剩 1，仍然在架；把它改成 0 库存来测下架
    const e = await patch('/api/items/' + item.C.id, { body: { stock: 0 }, token: users.seller.token });
    eq(e.status, 200);
    const detail = await get('/api/items/' + item.C.id);
    eq(detail.data.item.status, 'soldout');
    r = await post('/api/applications', { body: { itemId: item.C.id, qty: 1 }, token: users.buyer2.token });
    eq(r.status, 409);
  });

  await t('下架（DELETE）商品后不再出现在集市，非本人 403', async () => {
    const before = await get('/api/feed');
    ok(before.data.total >= 1, '应有在架商品可下架');
    const r = await del('/api/items/' + item.A.id, { token: users.seller.token });
    eq(r.status, 200);
    const after = await get('/api/feed');
    eq(after.data.total, before.data.total - 1);
    const detail = await get('/api/items/' + item.A.id);
    eq(detail.data.item.status, 'removed');
    const r2 = await del('/api/items/' + item.A.id, { token: users.buyer.token });
    eq(r2.status, 403);
  });

  /* ---------------- 6. 通知 ---------------- */
  group('6. 通知');

  await t('卖家通知：有未读、按类型统计', async () => {
    const r = await get('/api/notifications', { token: users.seller.token });
    eq(r.status, 200);
    ok(r.data.unread > 0, '应有未读通知');
    ok(r.data.notifications.length > 0, '应有通知列表');
    ok(Object.keys(r.data.byType).length > 0, 'byType 为空');
  });

  await t('标记指定通知已读 → 未读数下降', async () => {
    const before = await get('/api/notifications', { token: users.seller.token });
    const ids = before.data.notifications.filter((n) => !n.read).slice(0, 2).map((n) => n.id);
    ok(ids.length > 0, '没有未读通知可标记');
    const r = await post('/api/notifications/read', { body: { ids }, token: users.seller.token });
    eq(r.status, 200);
    const after = await get('/api/notifications', { token: users.seller.token });
    ok(after.data.unread < before.data.unread, '未读数没下降');
  });

  await t('全部已读', async () => {
    const r = await post('/api/notifications/read', { body: {}, token: users.seller.token });
    eq(r.status, 200);
    const after = await get('/api/notifications', { token: users.seller.token });
    eq(after.data.unread, 0);
  });

  /* ---------------- 7. AI ---------------- */
  group('7. AI 生成 / 内容安全');

  await t('AI 未配置 Key 时走模板兜底，并按标题猜分类', async () => {
    const r = await post('/api/ai/describe', {
      body: { image: PNG, title: '高等数学 第七版 教材', category: '其他', condition: 9 },
      token: users.seller.token,
    });
    eq(r.status, 200);
    eq(r.data.reason, 'unconfigured');
    eq(r.data.ok, false);
    eq(r.data.category, '书籍');
    ok(r.data.title && r.data.price > 0 && r.data.description, '模板内容不完整');
  });

  await t('AI 分类兜底：键盘→数码 / 篮球→运动 / 外套→服装', async () => {
    const cases = [
      ['机械键盘 87 键', '数码'],
      ['斯伯丁 篮球', '运动'],
      ['优衣库 外套', '服装'],
      ['雅马哈 吉他', '乐器'],
      ['护眼台灯', '生活'],
    ];
    for (const [title, cat] of cases) {
      const r = await post('/api/ai/describe', { body: { image: PNG, title, category: '其他', condition: 8 }, token: users.seller.token });
      eq(r.data.category, cat, title);
    }
  });

  await t('AI 图片格式非法 400', async () => {
    const r = await post('/api/ai/describe', { body: { image: 'not-an-image' }, token: users.seller.token });
    eq(r.status, 400);
  });

  await t('AI 命中内容安全直接 blocked', async () => {
    const r = await post('/api/ai/describe', { body: { image: PNG, title: '代写作业', category: '其他', condition: 8 }, token: users.seller.token });
    eq(r.status, 200);
    eq(r.data.blocked, true);
    eq(r.data.category, '');
  });

  await t('AI 内容安全覆盖扑克牌 / 枪模型 / 现金', async () => {
    for (const title of ['扑克牌', 'AK47 枪模型', '出闲置现金']) {
      const r = await post('/api/ai/describe', { body: { image: PNG, title, category: '其他', condition: 8 }, token: users.seller.token });
      eq(r.status, 200, title);
      eq(r.data.blocked, true, title);
      eq(r.data.category, '', title);
    }
  });

  await t('AI 未登录 401', async () => {
    const r = await post('/api/ai/describe', { body: { image: PNG } });
    eq(r.status, 401);
  });

  /* ---------------- 8. 微信登录 ---------------- */
  group('8. 微信登录');

  await t('微信状态接口可访问', async () => {
    const r = await get('/api/wechat/status');
    eq(r.status, 200);
    eq(typeof r.data.configured, 'boolean');
  });

  await t('微信登录缺 code 400', async () => {
    const r = await post('/api/wechat/login', { body: {} });
    eq(r.status, 400);
  });

  await t('微信登录未配置 AppSecret → 报错而不是 200', async () => {
    const r = await post('/api/wechat/login', { body: { code: 'fake-code' } });
    ok(r.status >= 400, '状态应是错误：' + r.status);
    ok(r.data && r.data.error, '应返回 error');
  });

  await t('绑定接口票据无效 401', async () => {
    const r = await post('/api/wechat/bind', { body: { mode: 'login', bindToken: 'nope', username: 'e2e_buyer', password: PASS } });
    eq(r.status, 401);
    ok(/失效|过期/.test(r.data.error || ''), '提示不对：' + (r.data.error || ''));
  });

  /* ---------------- 9. 管理后台 ---------------- */
  group('9. 管理后台');

  let monitorToken = '';
  await t('未登录访问监控接口 401', async () => {
    for (const p of ['/api/monitor/overview', '/api/monitor/users', '/api/monitor/logs', '/api/monitor/settings']) {
      const r = await get(p);
      eq(r.status, 401, p);
    }
  });

  await t('错误口令 401', async () => {
    const r = await post('/api/monitor/login', { body: { password: 'wrong' } });
    eq(r.status, 401);
  });

  await t('正确口令登录（小程序模式返回 monitorToken）', async () => {
    const r = await post('/api/monitor/login', { body: { password: MONITOR_PASSWORD }, headers: { 'x-client': 'miniprogram' } });
    eq(r.status, 200);
    ok(r.data.monitorToken, '应返回 monitorToken');
    monitorToken = r.data.monitorToken;
  });

  await t('概览：统计数字与页面对应', async () => {
    const r = await get('/api/monitor/overview', { monitorToken });
    eq(r.status, 200);
    const s = r.data.stats;
    eq(s.users, 3);
    ok(s.itemsTotal >= 2, 'itemsTotal 不对');
    eq(s.orders, 3);
    ok(s.visits >= 1, '访问数应增加');
    ok(r.data.server && typeof r.data.server.uptime === 'number', 'server 信息缺失');
    eq(r.data.settings.configured, false);
  });

  await t('账号列表：明文密码 / 商品数 / 在线字段', async () => {
    const r = await get('/api/monitor/users', { monitorToken });
    eq(r.status, 200);
    eq(r.data.total, 3);
    const seller = r.data.users.find((u) => u.username === 'e2e_seller');
    ok(seller, '缺少卖家账号');
    eq(seller.password, PASS);
    eq(seller.hasPassword, true);
    eq(seller.items, 3);
    eq(typeof seller.online, 'boolean');
  });

  await t('重置密码：太短 400；成功后旧会话失效', async () => {
    let r = await post('/api/monitor/users/' + users.buyer2.id + '/password', { body: { password: '123' }, monitorToken });
    eq(r.status, 400);

    r = await post('/api/monitor/users/' + users.buyer2.id + '/password', { body: { password: 'NewPass123' }, monitorToken });
    eq(r.status, 200);
    eq(r.data.password, 'NewPass123');

    const me = await get('/api/favorites', { token: users.buyer2.token });
    eq(me.status, 401, '旧 token 应失效');

    const login = await post('/api/login', { body: { username: 'e2e_buyer2', password: 'NewPass123' }, headers: { 'x-client': 'miniprogram' } });
    eq(login.status, 200);
    users.buyer2.token = login.data.sessionToken;
  });

  await t('操作日志：有条目且不超过 50 条', async () => {
    const r = await get('/api/monitor/logs', { monitorToken });
    eq(r.status, 200);
    ok(r.data.logs.length > 0, '日志为空');
    ok(r.data.logs.length <= 50, '日志超过 50 条');
    ok(r.data.logs.some((l) => l.type === 'login'), '应有登录日志');
  });

  await t('AI 配置：读 / Base URL 校验 / 写入 / 清 Key', async () => {
    let r = await get('/api/monitor/settings', { monitorToken });
    eq(r.status, 200);
    eq(r.data.configured, false);

    r = await post('/api/monitor/settings', { body: { baseUrl: 'ftp://x' }, monitorToken });
    eq(r.status, 400);

    r = await post('/api/monitor/settings', { body: { apiKey: 'sk-test-123456', baseUrl: 'https://api.example.com/', model: 'test-model' }, monitorToken });
    eq(r.status, 200);
    eq(r.data.settings.configured, true);
    ok(/••••/.test(r.data.settings.apiKeyMasked), 'Key 应打码');

    r = await post('/api/monitor/settings', { body: { clearKey: true }, monitorToken });
    eq(r.data.settings.configured, false);
  });

  await t('校区码配置：读取 / 格式校验 / 保存', async () => {
    let r = await get('/api/monitor/settings', { monitorToken });
    eq(r.status, 200);
    eq(r.data.campusCode, CAMPUS_CODE);
    eq(r.data.campusPassword, CAMPUS_PASSWORD);

    r = await post('/api/monitor/settings', { body: { campusCode: '12' }, monitorToken });
    eq(r.status, 400);
    r = await post('/api/monitor/settings', { body: { campusPassword: 'abcd' }, monitorToken });
    eq(r.status, 400);

    r = await post('/api/monitor/settings', { body: { campusCode: '4321', campusPassword: '8765' }, monitorToken });
    eq(r.status, 200);
    eq(r.data.settings.campusCode, '4321');
    eq(r.data.settings.campusPassword, '8765');

    // 旧校区码立刻失效，新校区码可以注册
    const oldCode = await post('/api/register', { body: { realName: '校区测试', username: 'e2e_old_code', className: '测试 2301', password: PASS, password2: PASS, campusCode: CAMPUS_CODE, campusPassword: CAMPUS_PASSWORD } });
    eq(oldCode.status, 403);
    const newCode = await post('/api/register', { body: { realName: '校区测试', username: 'e2e_new_code', className: '测试 2301', password: PASS, password2: PASS, campusCode: '4321', campusPassword: '8765' }, headers: { 'x-client': 'miniprogram' } });
    eq(newCode.status, 201);
    const users = await get('/api/monitor/users', { monitorToken });
    eq(users.data.users.find((u) => u.username === 'e2e_new_code').campusCode, '4321');

    // 恢复默认校区码，后面的注册用例继续用默认值
    r = await post('/api/monitor/settings', { body: { campusCode: CAMPUS_CODE, campusPassword: CAMPUS_PASSWORD }, monitorToken });
    eq(r.status, 200);
    eq(r.data.settings.campusCode, CAMPUS_CODE);
  });

  await t('清除数据：参数校验', async () => {
    let r = await post('/api/monitor/clear-data', { body: { confirm: '清除' }, monitorToken });
    eq(r.status, 400);
    r = await post('/api/monitor/clear-data', { body: { items: true, confirm: '确认' }, monitorToken });
    eq(r.status, 400);
  });

  await t('清除商品：保留账号与会话', async () => {
    const before = await get('/api/monitor/overview', { monitorToken });
    const r = await post('/api/monitor/clear-data', { body: { items: true, confirm: '清除' }, monitorToken });
    eq(r.status, 200);
    eq(r.data.cleared.items, before.data.stats.itemsTotal);
    ok(r.data.cleared.users === 0, '只清商品不该动账号');
    const after = await get('/api/monitor/overview', { monitorToken });
    eq(after.data.stats.itemsTotal, 0);
    eq(after.data.stats.users, before.data.stats.users);
    eq(after.data.stats.orders, 0);
  });

  await t('清除用户：账号 / 会话清零，管理员仍在线', async () => {
    const r = await post('/api/monitor/clear-data', { body: { users: true, confirm: '清除' }, monitorToken });
    eq(r.status, 200);
    ok(r.data.cleared.users > 0, '应清掉账号');
    const after = await get('/api/monitor/overview', { monitorToken });
    eq(after.data.stats.users, 0);
    eq(after.data.stats.sessions, 0);
    const me = await get('/api/me', { token: users.seller.token });
    eq(me.data.user, null, '被清掉账号的 token 不应再有效');
  });

  await t('网页版监控登录（Cookie）可用，退出后失效', async () => {
    const login = await post('/api/monitor/login', { body: { password: MONITOR_PASSWORD } });
    eq(login.status, 200);
    eq(login.data.monitorToken, undefined);
    const r = await get('/api/monitor/overview', { cookie: true });
    eq(r.status, 200);
    const out = await post('/api/monitor/logout', { cookie: true });
    eq(out.status, 200);
    const r2 = await get('/api/monitor/overview', { cookie: true });
    eq(r2.status, 401);
  });

  /* ---------------- 10. 退出 / 异常处理 ---------------- */
  group('10. 退出登录 / 异常输入');

  await t('退出登录后 token 失效', async () => {
    const r = await post('/api/logout', { token: users.seller.token });
    eq(r.status, 200);
    const me = await get('/api/me', { token: users.seller.token });
    eq(me.data.user, null);
  });

  await t('错误 JSON 400，而不是 500', async () => {
    const r = await post('/api/login', { raw: '{bad json', headers: { 'Content-Type': 'application/json' } });
    eq(r.status, 400);
    ok(r.data && r.data.error, '应返回 error');
  });

  await t('超大请求体被拒绝（> 14MB）', async () => {
    const big = 'x'.repeat(15 * 1024 * 1024);
    let status = 0;
    try {
      const r = await post('/api/login', { raw: JSON.stringify({ username: 'a', password: big }), headers: { 'Content-Type': 'application/json' } });
      status = r.status;
    } catch (e) {
      status = -1; // 服务端直接断开连接也算拦住
    }
    ok(status === 413 || status === 400 || status === -1, '应拒绝超大请求体，实际：' + status);
  });

  /* ---------------- 11. 游标分页 ---------------- */
  group('11. 游标分页');

  await t('游标翻页：不重复、不遗漏，排序保持稳定', async () => {
    const cu = await register('cursor', { realName: '游标测试卖家', username: 'e2e_cursor', className: '测试 2301' });
    const prices = [10, 20, 20, 5, 40, 15];
    for (let i = 0; i < prices.length; i += 1) {
      const r = await post('/api/items', {
        body: {
          title: '游标测试商品 ' + i, description: '用于游标分页测试', condition: 9, qty: 1,
          price: prices[i], category: '其他', images: [imageUrl],
        },
        token: cu.token,
      });
      eq(r.status, 201);
    }
    const all = await get('/api/feed?sort=price-asc&size=30');
    ok(all.data.total >= 6, '应有至少 6 件在架商品');
    const walked = [];
    let cursor = '';
    let guard = 0;
    let prev = null;
    do {
      const r = await get('/api/feed?sort=price-asc&size=4' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      eq(r.status, 200);
      ok(r.data.items.length > 0 && r.data.items.length <= 4, '每页数量不对');
      r.data.items.forEach((it) => {
        if (prev != null) ok(it.price >= prev, '价格应非递减：' + prev + ' -> ' + it.price);
        prev = it.price;
        walked.push(it.id);
      });
      cursor = r.data.nextCursor;
      ok(r.data.hasMore === !!cursor, 'hasMore 与 nextCursor 应一致');
      guard += 1;
    } while (cursor && guard < 20);
    ok(guard >= 2, '应至少翻两页');
    eq(walked.length, all.data.total, '游标翻页应拿到全部在架商品');
    eq(new Set(walked).size, walked.length, '游标翻页不应重复');
    eq(walked.slice().sort(), all.data.items.map((i) => i.id).slice().sort(), '结果集合应与一次取全一致');

    const bad = await get('/api/feed?cursor=not-a-cursor');
    eq(bad.status, 400);
    const first = await get('/api/feed?sort=price-asc&size=4');
    const mismatch = await get('/api/feed?sort=price-desc&size=4&cursor=' + encodeURIComponent(first.data.nextCursor));
    eq(mismatch.status, 400, '换了排序还用旧游标应 400');
  });

  /* ---------------- 12. 学生 / 校区批量管理（/user） ---------------- */
  group('12. 学生 / 校区批量管理');

  await t('/user 页面可访问且需要管理员会话访问接口', async () => {
    const page = await get('/user');
    eq(page.status, 200);
    ok(String(page.data).includes('学生 / 校区管理'), '/user 页面内容不对');
    const r = await get('/api/user/campuses');
    eq(r.status, 401);
    const r2 = await post('/api/user/students/batch', { body: { rows: [] } });
    eq(r2.status, 401);
  });

  await t('校区列表：老的单校区自动迁移成「默认校区」', async () => {
    const r = await get('/api/user/campuses', { monitorToken });
    eq(r.status, 200);
    const def = r.data.campuses.find((c) => c.legacy);
    ok(def, '应有默认校区');
    eq(def.code, CAMPUS_CODE);
    eq(def.password, CAMPUS_PASSWORD);
    ok(def.students >= 1, '默认校区应已有注册学生');
  });

  await t('批量添加校区：合法行入库，重复码 / 格式错误单独报错', async () => {
    let r = await post('/api/user/campuses', { body: { name: '坏校区', code: '12', password: '3001' }, monitorToken });
    eq(r.status, 400);
    r = await post('/api/user/campuses/batch', {
      body: {
        rows: [
          { name: '东校区', code: '2001', password: '3001' },
          { name: '', code: '2002', password: '3002' },
          { name: '重复码校区', code: '2001', password: '9999' },
          { name: '坏码校区', code: '12', password: '3003' },
          { name: '西校区', code: '2003', password: '3003' },
        ],
      },
      monitorToken,
    });
    eq(r.status, 200);
    eq(r.data.created.length, 3);
    eq(r.data.failed.length, 2);
    eq(r.data.created.find((c) => c.code === '2002').name, '校区2002', '校区名留空应自动生成');
    eq(r.data.failed[0].code, '2001');
    const list = await get('/api/user/campuses', { monitorToken });
    eq(list.data.campuses.length, 4);
  });

  await t('多校区注册：新校区码 + 校区密码核验通过并记录所属校区', async () => {
    const r = await post('/api/register', {
      body: { realName: '东校区同学', username: 'e2e_east', className: '高一(1)班', password: PASS, password2: PASS, campusCode: '2001', campusPassword: '3001' },
      headers: { 'x-client': 'miniprogram' },
    });
    eq(r.status, 201);
    const bad = await post('/api/register', {
      body: { realName: '东校区同学2', username: 'e2e_east2', className: '高一(1)班', password: PASS, password2: PASS, campusCode: '2001', campusPassword: '9999' },
    });
    eq(bad.status, 403);
    const s = await get('/api/user/students?q=e2e_east', { monitorToken });
    const u = s.data.students.find((x) => x.username === 'e2e_east');
    ok(u, '应能查到新注册学生');
    eq(u.campusCode, '2001');
    eq(u.campusName, '东校区');
  });

  await t('批量添加学生：自动用户名 / 默认密码 / 逐行报错', async () => {
    let r = await post('/api/user/students/batch', { body: { rows: [] }, monitorToken });
    eq(r.status, 400);
    r = await post('/api/user/students/batch', {
      body: {
        defaultPassword: 'InitPass1',
        rows: [
          { realName: '批量甲', className: '高一(1)班', campus: '2001' },
          { realName: '批量乙', className: '高一(1)班', campus: '2002', username: 'e2e_batch_b', password: 'BatchPass1' },
          { realName: '批量丙', className: '高一(2)班', campus: '2001', username: 'e2e_batch_b', password: 'BatchPass1' },
          { realName: '批量丁', className: '高一(2)班', campus: '9999' },
          { realName: '批', className: '高一(2)班', campus: '2001' },
          { realName: '批量戊', className: '高一(3)班' },
        ],
      },
      monitorToken,
    });
    eq(r.status, 200);
    eq(r.data.created.length, 2);
    eq(r.data.failed.length, 4);
    const auto = r.data.created.find((c) => c.realName === '批量甲');
    ok(/^stu\d{4,}$/.test(auto.username), '应自动生成 stu0001 形式的用户名');
    eq(auto.password, 'InitPass1');
    eq(auto.campusName, '东校区');
    const explicit = r.data.created.find((c) => c.realName === '批量乙');
    eq(explicit.username, 'e2e_batch_b');
    eq(explicit.password, 'BatchPass1');
    ok(r.data.failed.some((f) => /已存在/.test(f.error)), '重复用户名应报错');
    ok(r.data.failed.some((f) => /校区不存在/.test(f.error)), '未知校区应报错');
    ok(r.data.failed.some((f) => /姓名/.test(f.error)), '姓名太短应报错');
    ok(r.data.failed.some((f) => /缺少校区/.test(f.error)), '缺校区应报错');

    const login = await post('/api/login', { body: { username: 'e2e_batch_b', password: 'BatchPass1' }, headers: { 'x-client': 'miniprogram' } });
    eq(login.status, 200, '批量添加的学生应能正常登录');
  });

  await t('批量添加学生：默认校区兜底 + 默认密码生效', async () => {
    const r = await post('/api/user/students/batch', {
      body: { defaultCampusCode: '2003', rows: [{ realName: '默认校区生', className: '高二(1)班' }] },
      monitorToken,
    });
    eq(r.status, 200);
    eq(r.data.created.length, 1);
    eq(r.data.created[0].campusCode, '2003');
    eq(r.data.created[0].password, '123456');
    const s = await get('/api/user/students?q=默认校区生', { monitorToken });
    eq(s.data.students[0].campusName, '西校区');
  });

  await t('修改校区：学生校区快照同步、旧校区码失效', async () => {
    const list = await get('/api/user/campuses', { monitorToken });
    const east = list.data.campuses.find((c) => c.code === '2001');
    let r = await patch('/api/user/campuses/' + east.id, { body: { name: '东校区（新）', code: '2011', password: '3011' }, monitorToken });
    eq(r.status, 200);
    ok(r.data.updatedStudents >= 2, '应同步到该校区学生');
    r = await patch('/api/user/campuses/' + east.id, { body: { code: '2002' }, monitorToken });
    eq(r.status, 409, '改成已被占用的校区码应 409');
    const s = await get('/api/user/students?q=' + encodeURIComponent('批量甲'), { monitorToken });
    eq(s.data.students[0].campusCode, '2011');
    eq(s.data.students[0].campusName, '东校区（新）');
    const bad = await post('/api/register', {
      body: { realName: '旧码同学', username: 'e2e_oldcampus', className: '高一(1)班', password: PASS, password2: PASS, campusCode: '2001', campusPassword: '3001' },
    });
    eq(bad.status, 403, '旧校区码应失效');
  });

  await t('删除校区：有学生时必须指定转移目标，转移后学生保留', async () => {
    const list = await get('/api/user/campuses', { monitorToken });
    const east = list.data.campuses.find((c) => c.code === '2011');
    const west = list.data.campuses.find((c) => c.code === '2003');
    let r = await del('/api/user/campuses/' + east.id, { body: {}, monitorToken });
    eq(r.status, 409, '有学生且没给 moveTo 应拒绝');
    r = await del('/api/user/campuses/' + east.id, { body: { moveTo: west.id }, monitorToken });
    eq(r.status, 200);
    ok(r.data.moved >= 2, '应转移学生');
    const s = await get('/api/user/students?q=' + encodeURIComponent('批量甲'), { monitorToken });
    eq(s.data.students[0].campusCode, '2003');
    eq(s.data.students[0].campusName, '西校区');
    // 没有学生的校区可直接删除
    const created = await post('/api/user/campuses', { body: { name: '临时校区', code: '2099', password: '3099' }, monitorToken });
    eq(created.status, 201);
    r = await del('/api/user/campuses/' + created.data.campus.id, { body: {}, monitorToken });
    eq(r.status, 200);
  });

  await t('/user 修改默认校区后 /admin 的校区核验同步更新', async () => {
    const list = await get('/api/user/campuses', { monitorToken });
    const def = list.data.campuses.find((c) => c.legacy);
    let r = await patch('/api/user/campuses/' + def.id, { body: { code: '4321' }, monitorToken });
    eq(r.status, 200);
    let s = await get('/api/monitor/settings', { monitorToken });
    eq(s.data.campusCode, '4321');
    r = await patch('/api/user/campuses/' + def.id, { body: { code: CAMPUS_CODE }, monitorToken });
    eq(r.status, 200);
    s = await get('/api/monitor/settings', { monitorToken });
    eq(s.data.campusCode, CAMPUS_CODE);
  });

  await t('导入 Excel(.xlsx)：服务端解析成 TSV', async () => {
    const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'students.xlsx'));
    const r = await post('/api/user/parse-file', {
      body: { filename: '学生名单.xlsx', base64: buf.toString('base64') },
      monitorToken,
    });
    eq(r.status, 200);
    ok(r.data.text.indexOf('姓名\t班级\t校区码\t用户名\t密码') === 0, '应保留表头：' + JSON.stringify(r.data.text));
    ok(r.data.text.indexOf('张三\t高一(1)班\t1001\tzhangsan\t123456') >= 0, '应读到张三这一行');
    ok(r.data.text.indexOf('王 五\t高一(3)班\t1002\twangwu\tabc12345') >= 0, '应读到带空格的姓名');
  });

  await t('导入文件：旧版 .xls / 非法内容给出 400', async () => {
    let r = await post('/api/user/parse-file', { body: { filename: '旧名单.xls', base64: Buffer.from('abc').toString('base64') }, monitorToken });
    eq(r.status, 400);
    r = await post('/api/user/parse-file', { body: { filename: '假.xlsx', base64: Buffer.from('not a zip').toString('base64') }, monitorToken });
    eq(r.status, 400);
    r = await post('/api/user/parse-file', { body: { filename: '空.csv', base64: '' }, monitorToken });
    eq(r.status, 400);
  });
}

/* ---------------------------------------------------------------- 收尾 */

(async () => {
  const started = Date.now();
  console.log('临时数据目录：' + DATA_DIR);
  try {
    await main();
  } catch (e) {
    failures.push({ group: '启动/运行', name: '测试进程异常', error: e.stack || e.message });
    console.error('\n测试进程异常：', e);
  } finally {
    stopServer();
    const total = passed + failures.length;
    const ms = Date.now() - started;
    console.log('\n' + '─'.repeat(56));
    console.log(`通过 ${passed}/${total} 项，失败 ${failures.length} 项，用时 ${(ms / 1000).toFixed(1)}s`);
    if (failures.length) {
      console.log('\n失败明细：');
      failures.forEach((f) => console.log('  ✗ [' + f.group + '] ' + f.name + '\n      ' + f.error));
    }
    if (process.env.KEEP) {
      console.log('\nKEEP=1，保留临时目录：' + DATA_DIR);
    } else {
      try {
        fs.rmSync(TMP, { recursive: true, force: true });
      } catch (e) {
        /* ignore */
      }
    }
    process.exit(failures.length ? 1 : 0);
  }
})();
