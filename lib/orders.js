'use strict';
/* 订单生命周期：库存释放与「超时未确认面交自动关闭」。 */
const store = require('./store');
const { notify, pushLog } = require('./views');

const db = () => store.db;

/** 默认 72 小时未确认面交则自动关闭；可用 ORDER_TTL_MS 或 ORDER_TTL_HOURS 调整。 */
function ttlFromEnv(env) {
  const e = env || process.env;
  const ms = Number(e.ORDER_TTL_MS);
  if (Number.isFinite(ms) && ms > 0) return Math.floor(ms);
  const hours = Number(e.ORDER_TTL_HOURS);
  if (Number.isFinite(hours) && hours > 0) return Math.floor(hours * 3600 * 1000);
  return 72 * 3600 * 1000;
}

function durationText(ms) {
  if (ms >= 3600 * 1000) {
    const h = Math.round(ms / (3600 * 1000) * 10) / 10;
    return (Number.isInteger(h) ? h : h.toFixed(1)) + ' 小时';
  }
  return Math.max(1, Math.round(ms / 60000)) + ' 分钟';
}

/** 取消/超时关单时把库存加回商品；售罄的重新上架。 */
function releaseStock(item, order) {
  if (!item) return;
  item.stock = Math.min(item.qty || 99, (item.stock || 0) + (order.qty || 0));
  if (item.status === 'soldout' && item.stock > 0) item.status = 'active';
}

/** 给没有截止时间的存量进行中订单补上 expiresAt（从下单时间起算）。 */
function ensureExpiry(order, ttlMs, now) {
  if ((order.status || 'active') !== 'active') return false;
  if (order.expiresAt) return false;
  const base = order.decidedAt || order.createdAt || (now == null ? Date.now() : now);
  order.expiresAt = base + ttlMs;
  return true;
}

/**
 * 扫描并关闭超时未确认的订单。
 * 返回 { expired, touched }：expired 为本次关闭的订单数，touched 表示需要落盘。
 * 全部同步执行，Node 单线程下不会和确认/取消请求交错。
 */
function expireOrders(options) {
  const opts = options || {};
  const ttlMs = opts.ttlMs || ttlFromEnv();
  const now = opts.now == null ? Date.now() : opts.now;
  let expired = 0;
  let touched = false;
  const list = db().orders.slice();
  for (let i = 0; i < list.length; i += 1) {
    const order = list[i];
    if ((order.status || 'active') !== 'active') continue;
    if (ensureExpiry(order, ttlMs, now)) touched = true;
    if (!(order.expiresAt <= now)) continue;

    order.status = 'cancelled';
    order.cancelledAt = now;
    order.cancelledBy = 'system';
    order.expired = true;
    order.cancelReason = '超过 ' + durationText(ttlMs) + '未确认面交，系统自动关闭';
    const item = db().items.find((x) => x.id === order.itemId);
    releaseStock(item, order);
    const title = item ? item.title : '交易';
    notify(order.buyerId, 'order', `订单《${title}》超过 ${durationText(ttlMs)}未确认面交，已自动关闭，库存已退回`, {
      link: 'orders',
      orderId: order.id,
      itemId: order.itemId,
    });
    notify(order.sellerId, 'order', `《${title}》的订单超过 ${durationText(ttlMs)}未确认面交，已自动关闭，库存已恢复`, {
      link: 'business',
      orderId: order.id,
      itemId: order.itemId,
    });
    pushLog('expire', null, `系统自动关闭了《${title}》的订单（超时未确认面交），库存已加回`);
    expired += 1;
    touched = true;
  }
  if (touched) store.save();
  return { expired, touched };
}

module.exports = { ttlFromEnv, durationText, releaseStock, ensureExpiry, expireOrders };
