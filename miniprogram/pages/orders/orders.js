const api = require('../../utils/api');
const fmt = require('../../utils/format');
const config = require('../../utils/config');
const themeUtil = require('../../utils/theme');

const RATE_WORDS = { 1: '不太满意', 2: '有待改进', 3: '还行', 4: '挺不错', 5: '很棒的交易' };

function decorateOrder(o) {
  const item = o.item || {};
  const other = o.other || {};
  return Object.assign({}, o, {
    cover: config.resolveImage((item.images || [])[0] || ''),
    itemTitle: item.title || '商品',
    otherName: other.realName || '同学',
    otherInitial: fmt.initial(other),
    otherColor: other.color || '#188a5a',
    totalText: fmt.money(o.total),
    timeText: fmt.timeAgo(o.createdAt),
    timeFullText: fmt.timeFull(o.createdAt),
    ratedStars: '★'.repeat(o.myRating || 0),
  });
}

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    orders: [],
    loading: true,
    error: '',
    rateOpen: false,
    rateOrder: null,
    score: 5,
    scoreText: RATE_WORDS[5],
    comment: '',
    submitting: false,
    stars: [1, 2, 3, 4, 5],
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.user) this.loadOrders();
  },

  onPullDownRefresh() {
    this.loadOrders().then(() => wx.stopPullDownRefresh());
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  noop() {},

  async loadOrders() {
    if (!this.data.loading) this.setData({ loading: true });
    try {
      const d = await api.get('/api/mine/orders');
      this.setData({
        orders: (d.orders || []).map(decorateOrder),
        loading: false,
        error: '',
      });
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  goItem(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: '/pages/detail/detail?id=' + id });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  openChat(e) {
    const id = e.currentTarget.dataset.order;
    wx.navigateTo({ url: '/pages/chat/chat?id=' + id });
  },

  openRate(e) {
    const id = e.currentTarget.dataset.order;
    const order = this.data.orders.filter((o) => o.id === id)[0];
    if (!order) return;
    this.setData({
      rateOpen: true,
      rateOrder: order,
      score: 5,
      scoreText: RATE_WORDS[5],
      comment: '',
      submitting: false,
    });
  },

  closeRate() {
    if (this.data.submitting) return;
    this.setData({ rateOpen: false });
  },

  pickStar(e) {
    const score = Number(e.currentTarget.dataset.score) || 5;
    this.setData({ score, scoreText: RATE_WORDS[score] });
  },

  onComment(e) {
    this.setData({ comment: e.detail.value });
  },

  async submitRate() {
    if (this.data.submitting) return;
    const order = this.data.rateOrder;
    if (!order) return;
    this.setData({ submitting: true });
    try {
      const r = await api.post('/api/orders/' + order.id + '/rate', {
        score: this.data.score,
        comment: (this.data.comment || '').trim(),
      });
      this.setData({ rateOpen: false, submitting: false });
      wx.showToast({
        title: '评分已提交，对方信誉 ' + Number(r.reputation).toFixed(1) + ' 分',
        icon: 'none',
      });
      this.loadOrders();
    } catch (e) {
      this.setData({ submitting: false });
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },
});
