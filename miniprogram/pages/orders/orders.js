const api = require('../../utils/api');
const fmt = require('../../utils/format');
const config = require('../../utils/config');
const image = require('../../utils/image');
const themeUtil = require('../../utils/theme');

const RATE_WORDS = { 1: '不太满意', 2: '有待改进', 3: '还行', 4: '挺不错', 5: '很棒的交易' };

function decorateOrder(o) {
  const item = o.item || {};
  const other = o.other || {};
  return Object.assign({}, o, {
    cover: config.resolveImage(item.coverThumb || (item.images || [])[0] || ''),
    itemTitle: item.title || '商品',
    otherName: other.realName || '同学',
    otherInitial: fmt.initial(other),
    otherColor: other.color || '#188a5a',
    totalText: fmt.money(o.total),
    timeText: fmt.timeAgo(o.createdAt),
    timeFullText: fmt.timeFull(o.createdAt),
    ratedStars: '★'.repeat(o.myRating || 0),
    statusText: o.status === 'completed' ? '已完成' : o.status === 'cancelled' ? '已取消' : '进行中',
    statusClass: o.status === 'completed' ? '' : o.status === 'cancelled' ? 'badge-plain' : 'badge-warn',
    endText: o.status === 'completed' ? fmt.timeFull(o.completedAt) : o.status === 'cancelled' ? fmt.timeFull(o.cancelledAt) : '',
    expireText: o.status === 'active' && o.expiresAt ? fmt.timeFull(o.expiresAt) : '',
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
      const orders = await image.localizeItems((d.orders || []).map(decorateOrder), ['cover']);
      this.setData({
        orders,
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
    if (!order.canRate) return wx.showToast({ title: '面交完成后才能评价', icon: 'none' });
    this.setData({
      rateOpen: true,
      rateOrder: order,
      score: 5,
      scoreText: RATE_WORDS[5],
      comment: '',
      submitting: false,
    });
  },

  confirmOrder(e) {
    const id = e.currentTarget.dataset.order;
    const order = this.data.orders.filter((o) => o.id === id)[0];
    if (!order) return;
    wx.showModal({
      title: '确认面交完成',
      content: '确认已经当面验货并完成交易？确认后订单结束，双方可以互相评价。',
      confirmText: '确认完成',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await api.post('/api/orders/' + id + '/confirm');
          getApp().loadNotices().catch(() => {});
          wx.showToast({ title: '交易已完成，可以评价了', icon: 'none' });
          this.loadOrders();
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      },
    });
  },

  cancelOrder(e) {
    const id = e.currentTarget.dataset.order;
    const order = this.data.orders.filter((o) => o.id === id)[0];
    if (!order) return;
    wx.showModal({
      title: '取消这笔订单',
      content: '取消后库存会加回商品，确定要取消吗？',
      editable: true,
      placeholderText: '取消原因（选填）',
      confirmText: '取消订单',
      confirmColor: '#c94f3d',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await api.post('/api/orders/' + id + '/cancel', { reason: (res.content || '').trim() });
          getApp().globalData.feedDirty = true;
          getApp().loadNotices().catch(() => {});
          wx.showToast({ title: '订单已取消', icon: 'none' });
          this.loadOrders();
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      },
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
