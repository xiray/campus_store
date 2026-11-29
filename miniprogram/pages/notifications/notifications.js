const api = require('../../utils/api');
const fmt = require('../../utils/format');
const themeUtil = require('../../utils/theme');

const ICONS = {
  apply: '✉',
  decision: '✓',
  chat: '◔',
  rate: '★',
  favorite: '♡',
  soldout: '▦',
  order: '▤',
  price: '↓',
};

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    list: [],
    unread: 0,
    loading: true,
    error: '',
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.user) this.loadNotices();
  },

  onPullDownRefresh() {
    this.loadNotices().then(() => wx.stopPullDownRefresh());
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  async loadNotices() {
    if (!this.data.loading) this.setData({ loading: true });
    try {
      const d = await api.get('/api/notifications');
      const list = (d.notifications || []).map((n) =>
        Object.assign({}, n, {
          icon: ICONS[n.type] || '◔',
          timeText: fmt.timeAgo(n.createdAt),
          unread: !n.read,
        })
      );
      this.setData({ list, unread: d.unread || 0, loading: false, error: '' });
      if (d.unread) {
        getApp().globalData.unread = 0;
        getApp().updateBadge(0);
        api.post('/api/notifications/read', {}).catch(() => {});
      } else {
        getApp().globalData.unread = 0;
        getApp().updateBadge(0);
      }
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  async openNotice(e) {
    const id = e.currentTarget.dataset.id;
    const n = this.data.list.filter((x) => x.id === id)[0];
    if (!n) return;
    if (n.unread) {
      this.setData({
        list: this.data.list.map((x) => (x.id === id ? Object.assign({}, x, { unread: false }) : x)),
      });
      api.post('/api/notifications/read', { ids: [id] }).catch(() => {});
    }
    if (n.link === 'applications') return wx.navigateTo({ url: '/pages/applications/applications' });
    if (n.link === 'business') return wx.navigateTo({ url: '/pages/business/business' });
    if (n.link === 'orders') return wx.navigateTo({ url: '/pages/orders/orders' });
    if (n.link === 'chat' && n.orderId) return wx.navigateTo({ url: '/pages/chat/chat?id=' + n.orderId });
    if (n.link === 'chat' && n.itemId) {
      return wx.navigateTo({
        url: '/pages/chat/chat?item=' + n.itemId + (n.buyerId ? '&peer=' + n.buyerId : ''),
      });
    }
    if (n.orderId) return wx.navigateTo({ url: '/pages/chat/chat?id=' + n.orderId });
    if (n.itemId) return wx.navigateTo({ url: '/pages/detail/detail?id=' + n.itemId });
  },

  async readAll() {
    try {
      await api.post('/api/notifications/read', {});
      this.setData({
        list: this.data.list.map((n) => Object.assign({}, n, { unread: false })),
        unread: 0,
      });
      const app = getApp();
      app.globalData.unread = 0;
      app.updateBadge(0);
      wx.showToast({ title: '都标记为已读', icon: 'none' });
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },
});
