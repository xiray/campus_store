'use strict';
/* 集市列表查询：搜索、分类、排序、价格/时间筛选、分页。 */
const store = require('./store');
const { repOf, itemView } = require('./views');

const db = () => store.db;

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

module.exports = { feedQuery };
