/* 展示格式化工具 */
const config = require('./config');

const pad = (n) => String(n).padStart(2, '0');

function money(n) {
  const v = Number(n) || 0;
  return v % 1 === 0 ? String(v) : v.toFixed(2).replace(/0$/, '');
}

function timeAgo(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return m + ' 分钟前';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' 小时前';
  const d = Math.floor(h / 24);
  if (d < 7) return d + ' 天前';
  const date = new Date(ts);
  return date.getMonth() + 1 + '月' + date.getDate() + '日';
}

function timeFull(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.getMonth() + 1 + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function clock(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function initial(user) {
  const name = (user && (user.realName || user.username)) || '?';
  return String(name).trim().slice(0, 1);
}

function stars(score) {
  const n = Math.max(0, Math.min(5, Math.round(Number(score) || 0)));
  return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);
}

function repText(user) {
  if (!user || !user.reputation) return '新人';
  return Number(user.reputation).toFixed(1);
}

const COND_TEXT = {
  10: '全新未拆',
  9: '几乎全新',
  8: '九成新',
  7: '成色不错',
  6: '有使用痕迹',
  5: '比较旧',
};

/** 给商品补上视图需要的派生字段 */
function decorateItem(item) {
  if (!item) return null;
  const seller = item.seller || {};
  const images = item.images || [];
  return Object.assign({}, item, {
    // 卡片/列表用缩略图，详情页大图仍用 images 里的原图
    cover: config.resolveImage(item.coverThumb || images[0] || ''),
    coverFull: config.resolveImage(images[0] || ''),
    images: images.map((p) => config.resolveImage(p)),
    priceText: money(item.price),
    totalText: money((Number(item.price) || 0) * (Number(item.qty) || 1)),
    sellerName: seller.realName || seller.username || '同学',
    sellerInitial: initial(seller),
    sellerColor: seller.color || '#188a5a',
    repText: repText(seller),
    starsText: stars(seller.reputation),
    sold: item.status !== 'active',
    statusText: item.status === 'soldout' ? '已售罄' : item.status === 'removed' ? '已下架' : '',
    appliedPending: !!(item.applied && item.applied.status === 'pending'),
    conditionText: (item.condition || '') + '/10 新',
    timeText: timeAgo(item.createdAt),
    favOn: !!item.favorite,
  });
}

function emptyItem() {
  return null;
}

module.exports = {
  pad,
  money,
  timeAgo,
  timeFull,
  clock,
  initial,
  stars,
  repText,
  COND_TEXT,
  decorateItem,
  emptyItem,
};
