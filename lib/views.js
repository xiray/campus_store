'use strict';
/* 视图序列化 + 通知/日志：把数据层对象转换成接口返回的形状。 */
const store = require('./store');
const { thumbUrlOf } = require('./media');

const db = () => store.db;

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
    coverThumb: thumbUrlOf((item.images || [])[0] || ''),
    thumbs: (item.images || []).map(thumbUrlOf),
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
      ? {
          id: item.id, title: item.title, images: item.images, price: item.price, status: item.status, stock: item.stock,
          category: item.category, coverThumb: thumbUrlOf((item.images || [])[0] || ''),
        }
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
    expiresAt: o.expiresAt || null,
    expired: !!o.expired,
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
          coverThumb: thumbUrlOf((item.images || [])[0] || ''),
          price: item.price,
          category: item.category,
          condition: item.condition,
          status: item.status,
          stock: item.stock,
        }
      : { id: o.itemId, title: '商品已删除', images: [], coverThumb: '', price: 0, category: '', condition: 0, status: 'removed', stock: 0 },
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

module.exports = {
  repOf,
  publicUser,
  pendingCountOf,
  inquiriesOf,
  itemView,
  appView,
  orderView,
  messageView,
  notify,
  pushLog,
};
