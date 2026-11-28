const api = require('../../utils/api');
const fmt = require('../../utils/format');
const config = require('../../utils/config');
const themeUtil = require('../../utils/theme');

function decorateApp(a) {
  const item = a.item || {};
  const seller = a.seller || {};
  return Object.assign({}, a, {
    cover: config.resolveImage((item.images || [])[0] || ''),
    itemTitle: item.title || '商品',
    sellerName: seller.realName || '同学',
    priceText: fmt.money((Number(item.price) || 0) * (Number(a.qty) || 1)),
    timeText: fmt.timeAgo(a.createdAt),
    timeFullText: fmt.timeFull(a.createdAt),
    statusText: a.status === 'pending' ? '等待卖家回复' : a.status === 'approved' ? '卖家已同意' : '已被拒绝',
    statusClass: a.status === 'pending' ? 'badge-warn' : a.status === 'approved' ? '' : 'badge-danger',
  });
}

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    applications: [],
    pendingCount: 0,
    loading: true,
    error: '',
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.user) this.loadApplications();
  },

  onPullDownRefresh() {
    this.loadApplications().then(() => wx.stopPullDownRefresh());
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  async loadApplications() {
    if (!this.data.loading) this.setData({ loading: true });
    try {
      const d = await api.get('/api/mine/applications');
      const all = (d.applications || []).map(decorateApp);
      const visible = all.filter((a) => {
        if (a.status === 'pending') return true;
        return !a.ack;
      });
      visible.sort((a, b) => {
        const rank = { pending: 0, approved: 1, rejected: 2 };
        return rank[a.status] - rank[b.status] || b.createdAt - a.createdAt;
      });
      this.setData({
        applications: visible,
        pendingCount: all.filter((a) => a.status === 'pending').length,
        loading: false,
        error: '',
      });
      getApp().loadNotices().catch(() => {});
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  async ack(e) {
    const id = e.currentTarget.dataset.id;
    const app = this.data.applications.filter((a) => a.id === id)[0];
    if (!app) return;
    try {
      await api.post('/api/applications/' + id + '/ack');
      if (app.status === 'approved') {
        wx.navigateTo({ url: '/pages/orders/orders' });
      } else {
        wx.showToast({ title: '已移出列表', icon: 'none' });
        this.loadApplications();
      }
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  openChat(e) {
    const orderId = e.currentTarget.dataset.order;
    if (orderId) wx.navigateTo({ url: '/pages/chat/chat?id=' + orderId });
  },

  goItem(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: '/pages/detail/detail?id=' + id });
  },
});
