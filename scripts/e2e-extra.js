#!/usr/bin/env node
'use strict';
/**
 * 额外端到端回归（不碰项目 data/）：
 * 1. db.json 损坏时服务拒绝启动：原文件不动、生成 db.corrupt-*.json 备份、退出码非 0；
 * 2. 订单超时未确认面交 → 自动取消、库存退回、买卖双方收到通知；
 * 3. 优雅退出：SIGTERM 后停止收新请求，退出前把 80ms 防抖窗口里的改动落盘；
 * 4. /api/health 就绪检查字段完整（db / uploads / disk / ai）。
 *
 * 用法：node scripts/e2e-extra.js   （KEEP=1 保留临时目录）
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

const ROOT = path.join(__dirname, '..');
const PROJECT_DATA = path.join(ROOT, 'data');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-extra-'));
const PN="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let passed = 0;
const failures = [];

function ok(cond, msg) {
  if (!cond) throw new Error(msg || '断言失败');
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error((msg ? msg + '：' : '') + '期望 ' + b + '，实际 ' + a);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ✓ ' + name);
  } catch (e) {
    failures.push({ name, error: e });
    console.log('  ✗ ' + name + '\n      ' + e.message);
  }
}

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

async function startServer(dataDir, extraEnv) {
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  const env = Object.assign({}, process.env, {
    DATA_DIR: dataDir,
    PORT: String(port),
    HOST: '127.0.0.1',
    WX_APPID: '',
    WX_SECRET: '',
    MONITOR_PASSWORD: 'extra-monitor-pass',
    CAMPUS_CODE: '1234',
    CAMPUS_PASSWORD: '5678',
  }, extraEnv || {});
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  let exited = false;
  let exitInfo = null;
  const exitPromise = new Promise((resolve) => {
    child.on('exit', (code, signal) => {
      exited = true;
      exitInfo = { code, signal };
      resolve(exitInfo);
    });
  });
  return {
    child,
    base,
    get exited() { return exited; },
    get exitInfo() { return exitInfo; },
    logs: () => log,
    exit: () => exitPromise,
    async waitHealth(timeoutMs = 8000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (exited) throw new Error('服务端提前退出：\n' + log);
        try {
          const r = await fetch(base + '/api/health');
          if (r.ok) return await r.json();
        } catch (e) {
          /* 还没起来 */
        }
        await sleep(80);
      }
      throw new Error('服务端未在 ' + timeoutMs + 'ms 内就绪：\n' + log);
    },
  };
}

async function call(base, method, p, opts = {}) {
  const headers = Object.assign({}, opts.headers);
  if (opts.token) {
    headers['x-client'] = 'miniprogram';
    headers['x-session-token'] = opts.token;
  }
  let body;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(base + p, { method, headers, body });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json().catch(() => null) : await res.text();
  return { status: res.status, data };
}

(async () => {
  console.log('临时数据目录：' + TMP);

  /* ---------------- 1. 损坏的 db.json ---------------- */
  console.log('\n■ 1. 数据文件损坏保护');
  const corruptDir = path.join(TMP, 'corrupt', 'data');
  fs.mkdirSync(corruptDir, { recursive: true });
  const corruptFile = path.join(corruptDir, 'db.json');
  const corruptText = '{"users":[{"id":"u1"}], "items": [ 坏掉了';
  fs.writeFileSync(corruptFile, corruptText);

  const bad = await startServer(corruptDir, {});
  await test('损坏的 db.json：服务拒绝启动，退出码非 0', async () => {
    const info = await Promise.race([
      bad.exit(),
      sleep(6000).then(() => {
        throw new Error('服务端没有按预期退出：\n' + bad.logs());
      }),
    ]);
    ok(info.code !== 0, '退出码应非 0，实际 ' + JSON.stringify(info));
    ok(/数据文件无法解析/.test(bad.logs()), '错误日志应说明数据文件无法解析');
  });

  await test('损坏的 db.json：原文件未被改写，且生成了内容一致的备份', async () => {
    eq(fs.readFileSync(corruptFile, 'utf8'), corruptText, '原 db.json 被改写了');
    const backups = fs.readdirSync(corruptDir).filter((n) => /^db\.corrupt-.*\.json$/.test(n));
    ok(backups.length === 1, '应生成 1 个 db.corrupt-*.json，实际 ' + backups.length);
    eq(fs.readFileSync(path.join(corruptDir, backups[0]), 'utf8'), corruptText, '备份内容不一致');
    ok(!fs.existsSync(path.join(corruptDir, 'db.json.tmp')), '不应留下临时文件');
  });

  /* ---------------- 2. 订单超时 + 健康检查 + 优雅退出 ---------------- */
  console.log('\n■ 2. 订单超时自动关闭 / 健康检查 / 优雅退出');
  const dataDir = path.join(TMP, 'orders', 'data');
  if (path.resolve(dataDir) === path.resolve(PROJECT_DATA)) throw new Error('测试数据目录不能是项目 data/');
  fs.mkdirSync(dataDir, { recursive: true });
  const srv = await startServer(dataDir, { ORDER_TTL_MS: '700', ORDER_SWEEP_MS: '150' });
  const health = await srv.waitHealth();
  const base = srv.base;

  await test('GET /api/health：就绪字段完整（db / uploads / disk / ai）', async () => {
    eq(health.ok, true);
    eq(health.status, 'ok');
    eq(health.checks.db.ok, true);
    eq(health.checks.uploads.ok, true);
    eq(health.checks.disk.ok, true);
    eq(health.checks.ai.ok, true);
    eq(health.checks.ai.configured, false);
    eq(health.checks.shuttingDown.ok, true);
  });

  const reg = async (username, realName) => {
    const r = await call(base, 'POST', '/api/register', {
      body: { username, realName, className: '测试 2301', password: 'Aa123456', password2: 'Aa123456', campusCode: '1234', campusPassword: '5678' },
      headers: { 'x-client': 'miniprogram' },
    });
    ok(r.status === 201, '注册失败 ' + r.status + ' ' + JSON.stringify(r.data));
    return { id: r.data.user.id, token: r.data.sessionToken };
  };
  const seller = await reg('expiry_seller', '超时测试卖家');
  const buyer = await reg('expiry_buyer', '超时测试买家');

  const up = await call(base, 'POST', '/api/upload', { body: { image: PN }, token: seller.token });
  eq(up.status, 200);
  const made = await call(base, 'POST', '/api/items', {
    body: { title: '超时测试教材', description: '用于测试订单超时关闭', condition: 9, qty: 1, price: 12.5, category: '书籍', images: [up.data.url] },
    token: seller.token,
  });
  eq(made.status, 201);
  const itemId = made.data.item.id;
  const applied = await call(base, 'POST', '/api/applications', { body: { itemId, qty: 1 }, token: buyer.token });
  eq(applied.status, 201);
  const approved = await call(base, 'POST', '/api/applications/' + applied.data.application.id + '/decide', {
    body: { action: 'approve' }, token: seller.token,
  });
  eq(approved.status, 200);
  const order = approved.data.order;

  await test('同意申请后：订单带截止时间，库存扣到 0 且商品售罄', async () => {
    ok(order.expiresAt > Date.now(), 'expiresAt 应晚于当前时间');
    ok(order.expiresAt <= Date.now() + 700 + 50, 'expiresAt 应符合 ORDER_TTL_MS');
    eq(order.status, 'active');
    const d = await call(base, 'GET', '/api/items/' + itemId);
    eq(d.data.item.stock, 0);
    eq(d.data.item.status, 'soldout');
  });

  let expiredOrder = null;
  await test('超过 TTL 未确认：订单自动取消、库存退回并重新上架', async () => {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      const r = await call(base, 'GET', '/api/mine/orders', { token: buyer.token });
      const o = (r.data.orders || []).find((x) => x.id === order.id);
      if (o && o.status === 'cancelled') {
        expiredOrder = o;
        break;
      }
      await sleep(120);
    }
    ok(expiredOrder, '订单没有在预期时间内自动取消');
    eq(expiredOrder.expired, true);
    eq(expiredOrder.cancelledBy, 'system');
    ok(/超时|超过/.test(expiredOrder.cancelReason) && /自动关闭/.test(expiredOrder.cancelReason), '取消原因不对：' + expiredOrder.cancelReason);
    ok(expiredOrder.cancelledAt >= expiredOrder.expiresAt, '取消时间应晚于截止时间');
    const d = await call(base, 'GET', '/api/items/' + itemId);
    eq(d.data.item.stock, 1, '库存应退回');
    eq(d.data.item.status, 'active', '售罄商品应重新上架');
  });

  await test('超时关闭通知买卖双方', async () => {
    const nb = await call(base, 'GET', '/api/notifications', { token: buyer.token });
    const ns = await call(base, 'GET', '/api/notifications', { token: seller.token });
    const hitB = (nb.data.notifications || []).find((n) => n.orderId === order.id && /自动关闭/.test(n.text));
    const hitS = (ns.data.notifications || []).find((n) => n.orderId === order.id && /自动关闭/.test(n.text));
    ok(hitB, '买家没收到自动关闭通知');
    ok(hitS, '卖家没收到自动关闭通知');
    eq(hitB.link, 'orders');
    eq(hitS.link, 'business');
  });

  await test('已超时关闭的订单不能再确认 / 取消（409）', async () => {
    const c = await call(base, 'POST', '/api/orders/' + order.id + '/confirm', { token: buyer.token, body: {} });
    eq(c.status, 409);
    const c2 = await call(base, 'POST', '/api/orders/' + order.id + '/cancel', { token: buyer.token, body: {} });
    eq(c2.status, 409);
    const d = await call(base, 'GET', '/api/items/' + itemId);
    eq(d.data.item.stock, 1, '重复关单不应再次加库存');
  });

  await test('优雅退出：SIGTERM 后退出码 0，防抖窗口内的改动已落盘', async () => {
    // 注册后立刻 SIGTERM：此时 80ms 防抖还没触发，只有优雅退出时的 flush 能让它落盘
    const late = await reg('flush_probe', '落盘探针');
    ok(late.id, '注册失败');
    const t0 = Date.now();
    srv.child.kill('SIGTERM');
    const info = await Promise.race([
      srv.exit(),
      sleep(6000).then(() => {
        throw new Error('SIGTERM 后 6s 仍未退出：\n' + srv.logs());
      }),
    ]);
    ok(Date.now() - t0 < 6000, '优雅退出耗时过长');
    eq(info.code, 0, '退出码应为 0');
    ok(/停止接收新请求/.test(srv.logs()), '日志应说明停止接收新请求');
    const db = JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8'));
    ok(db.users.some((u) => u.username === 'flush_probe'), '退出前最后一批改动没有落盘');
    ok(db.orders.find((o) => o.id === order.id).status === 'cancelled', '订单关闭状态没有落盘');
  });

  console.log('\n' + '─'.repeat(56));
  const total = passed + failures.length;
  console.log(`通过 ${passed}/${total} 项，失败 ${failures.length} 项`);
  if (failures.length) {
    console.log('\n失败明细：');
    failures.forEach((f) => console.log('  ✗ ' + f.name + '\n      ' + (f.error.stack || f.error.message)));
  }
  if (process.env.KEEP) console.log('\nKEEP=1，保留临时目录：' + TMP);
  else {
    try {
      fs.rmSync(TMP, { recursive: true, force: true });
    } catch (e) {
      /* ignore */
    }
  }
  process.exit(failures.length ? 1 : 0);
})();
