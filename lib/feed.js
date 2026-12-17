'use strict';
/* 集市列表查询：搜索、分类、排序、价格/时间筛选、游标分页。 */
const crypto = require('crypto');
const store = require('./store');
const { repOf, itemView } = require('./views');
const { HttpError } = require('./http');

const db = () => store.db;

const SORTS = ['rep', 'new', 'price-asc', 'price-desc', 'hot'];

function numId(id) {
  const n = parseInt(String(id || '').replace(/^\D+/, ''), 10);
  return Number.isFinite(n) ? n : 0;
}

/** 同一批筛选条件下的排序签名：换筛选后旧游标作废，避免把两种排序拼在一起。 */
function signatureOf(o) {
  return crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex').slice(0, 16);
}

function encodeCursor(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(raw) {
  try {
    const text = Buffer.from(String(raw), 'base64url').toString('utf8');
    const obj = JSON.parse(text);
    if (!obj || obj.v !== 1) throw new Error('bad version');
    return obj;
  } catch (e) {
    throw new HttpError(400, '翻页游标无效，请重新加载列表');
  }
}

/**
 * 列表查询。
 * 兼容老客户端的 ?page=N 偏移分页；新客户端用响应里的 nextCursor 翻页：
 * 排序键 + id 作为完整次序，翻页期间有新商品发布也不会重复或漏项。
 */
function feedQuery(url, viewer) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const category = (url.searchParams.get('category') || '').trim();
  const rawSort = (url.searchParams.get('sort') || 'rep').trim();
  const sort = SORTS.indexOf(rawSort) >= 0 ? rawSort : 'rep';
  const sellerId = (url.searchParams.get('seller') || '').trim();
  const days = Number(url.searchParams.get('days') || 0) || 0;
  const minPrice = Number(url.searchParams.get('minPrice') || 0) || 0;
  const maxPrice = Number(url.searchParams.get('maxPrice') || 0) || 0;
  const parsedPage = Math.floor(Number(url.searchParams.get('page') || 1));
  const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;
  const parsedSize = Math.floor(Number(url.searchParams.get('size') || 12));
  const pageSize = Math.min(30, Math.max(4, Number.isFinite(parsedSize) ? parsedSize : 12));
  const cursorRaw = (url.searchParams.get('cursor') || '').trim();

  // 一次请求内预建索引：避免每个商品都全表 find / filter（旧实现是 O(n²) 级别）
  const usersById = new Map();
  db().users.forEach((u) => usersById.set(u.id, u));
  const favorites = new Set();
  if (viewer) {
    db().favorites.forEach((f) => {
      if (f.userId === viewer.id) favorites.add(f.itemId);
    });
  }
  const appliesByItem = new Map();
  const pendingAppsByItem = new Map();
  db().applications.forEach((a) => {
    appliesByItem.set(a.itemId, (appliesByItem.get(a.itemId) || 0) + 1);
    if (a.status === 'pending') pendingAppsByItem.set(a.itemId, (pendingAppsByItem.get(a.itemId) || 0) + 1);
  });

  const from = days > 0 ? Date.now() - days * 86400000 : 0;
  const list = [];
  const all = db().items;
  for (let i = 0; i < all.length; i += 1) {
    const item = all[i];
    if (item.status !== 'active') continue;
    if (sellerId && item.sellerId !== sellerId) continue;
    if (category && category !== '全部' && item.category !== category) continue;
    if (from && !(item.createdAt >= from)) continue;
    if (minPrice > 0 && !(item.price >= minPrice)) continue;
    if (maxPrice > 0 && !(item.price <= maxPrice)) continue;
    if (q) {
      const seller = usersById.get(item.sellerId);
      const hit =
        (item.title || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q) ||
        !!(seller && ((seller.realName || '').toLowerCase().includes(q) || (seller.username || '').toLowerCase().includes(q)));
      if (!hit) continue;
    }
    const seller = usersById.get(item.sellerId);
    list.push({
      item,
      createdAt: item.createdAt || 0,
      price: Number(item.price) || 0,
      rep: seller ? repOf(seller) : 0,
      applies: appliesByItem.get(item.id) || 0,
      pending: pendingAppsByItem.get(item.id) || 0,
      idNum: numId(item.id),
      id: String(item.id),
    });
  }

  /** 全序比较：选定的排序键之后，统一用 createdAt 倒序、id 倒序兜底，保证翻页稳定。 */
  function compare(a, b) {
    let d = 0;
    if (sort === 'price-asc') d = a.price - b.price;
    else if (sort === 'price-desc') d = b.price - a.price;
    else if (sort === 'hot') d = b.applies - a.applies;
    else if (sort === 'rep') d = b.rep - a.rep;
    if (d) return d;
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    if (b.idNum !== a.idNum) return b.idNum - a.idNum;
    return b.id.localeCompare(a.id);
  }
  list.sort(compare);

  const signature = signatureOf({ q, category, sort, sellerId, days, minPrice, maxPrice });
  const total = list.length;
  let start = (page - 1) * pageSize;
  let usedCursor = false;

  if (cursorRaw) {
    const c = decodeCursor(cursorRaw);
    if (c.sig !== signature) throw new HttpError(400, '筛选条件已变化，请重新加载列表');
    const key = {
      createdAt: Number(c.t) || 0,
      price: Number(c.p) || 0,
      rep: Number(c.r) || 0,
      applies: Number(c.a) || 0,
      idNum: Number(c.i) || 0,
      id: String(c.id || ''),
    };
    // 找到严格排在游标之后的第一个位置；即使游标对应的商品被删了也依然正确
    start = list.findIndex((m) => compare(m, key) > 0);
    if (start < 0) start = list.length;
    usedCursor = true;
  }

  const paged = list.slice(start, start + pageSize);
  const hasMore = start + pageSize < total;
  let nextCursor = '';
  if (hasMore && paged.length) {
    const last = paged[paged.length - 1];
    nextCursor = encodeCursor({
      v: 1,
      sig: signature,
      t: last.createdAt,
      p: last.price,
      r: last.rep,
      a: last.applies,
      i: last.idNum,
      id: last.id,
    });
  }

  return {
    items: paged.map((m) => {
      const view = itemView(m.item, viewer);
      if (view) {
        // 复用本请求已经算好的计数，itemView 内部不必再扫一遍 applications
        view.applyCount = m.applies;
        view.pendingCount = viewer && viewer.id === m.item.sellerId ? m.pending : undefined;
        view.favorite = favorites.has(m.item.id);
      }
      return view;
    }),
    total,
    page: usedCursor ? null : page,
    pageSize,
    hasMore,
    nextCursor,
    sort,
  };
}

module.exports = { feedQuery, SORTS };
