const api = require('../../utils/api');
const fmt = require('../../utils/format');
const config = require('../../utils/config');
const themeUtil = require('../../utils/theme');

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    starsText: '',
    repText: '新人',
    initial: '?',
    baseUrl: '',
    unread: 0,
    pendingApps: 0,
    favCount: 0,
    counts: { orders: 0, applications: 0, sales: 0, favorites: 0 },
    booted: false,
    ripple: { show: false, x: 0, y: 0, size: 0, color: '#f7f5f0' },
    pageAnim: 'page-enter-a',
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    app.syncTabBar();
    this.syncFromApp();
    const pageAnim = this.data.pageAnim === 'page-enter-a' ? 'page-enter-b' : 'page-enter-a';
    this.setData({ pageAnim });
    if (this.data.user) {
      app.refreshMe().then(() => this.syncFromApp());
      app.loadNotices().then(() => this.syncFromApp()).catch(() => {});
      this.loadDashboard();
    }
  },

  onPullDownRefresh() {
    const app = getApp();
    app.refreshMe().then(() => {
      this.syncFromApp();
      return this.loadDashboard();
    }).then(() => wx.stopPullDownRefresh());
  },

  syncFromApp() {
    const app = getApp();
    const user = app.globalData.user;
    const u = user
      ? Object.assign({}, user, {
          starsText: fmt.stars(user.reputation),
          repText: fmt.repText(user),
          initial: fmt.initial(user),
        })
      : null;
    this.setData({
      user: u,
      unread: app.globalData.unread || 0,
      pendingApps: app.globalData.pendingApps || 0,
      favCount: app.globalData.favCount || 0,
      baseUrl: config.getBaseUrl(),
      booted: true,
    });
  },

  async loadDashboard() {
    try {
      const [orders, apps, sales] = await Promise.all([
        api.get('/api/mine/orders'),
        api.get('/api/mine/applications'),
        api.get('/api/mine/sales'),
      ]);
      const pending = (sales.sales || []).reduce((n, s) => {
        return n + (s.applications || []).filter((a) => a.status === 'pending').length;
      }, 0);
      this.setData({
        counts: {
          orders: (orders.orders || []).length,
          applications: (apps.applications || []).filter((a) => a.status === 'pending').length,
          sales: pending,
          favorites: this.data.favCount,
        },
      });
    } catch (e) {}
  },

  /* ---------------- 交互 ---------------- */

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  goRegister() {
    wx.navigateTo({ url: '/pages/auth/auth?mode=register' });
  },

  goPage(e) {
    const url = e.currentTarget.dataset.url;
    if (!this.data.user) return this.goAuth();
    wx.navigateTo({ url });
  },

  goAdmin() {
    wx.navigateTo({ url: '/pages/admin/admin' });
  },

  onThemeTouch(e) {
    const t = e.touches && e.touches[0];
    if (t) this._themePoint = { x: t.clientX, y: t.clientY };
  },

  onThemeChange(e) {
    if (this._themeAnimating) return;
    const theme = e.detail.value ? 'dark' : 'light';
    if (theme === this.data.theme) return;
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const pt = this._themePoint || { x: info.windowWidth - 56, y: info.windowHeight - 150 };
    const radius = Math.max(pt.x, info.windowWidth - pt.x, pt.y, info.windowHeight - pt.y);
    const size = Math.ceil(radius * 2.2);
    this._themeAnimating = true;
    this.setData({
      ripple: { show: true, x: pt.x, y: pt.y, size, color: theme === 'dark' ? '#0f1412' : '#f7f5f0' },
    });
    setTimeout(() => {
      getApp().setTheme(theme);
      this.setData({ theme, isDark: theme === 'dark' });
    }, 420);
    setTimeout(() => {
      this.setData({ 'ripple.show': false });
      this._themeAnimating = false;
    }, 620);
  },

  editBaseUrl() {
    const self = this;
    wx.showModal({
      title: '服务端地址',
      editable: true,
      content: config.getBaseUrl(),
      placeholderText: 'http://192.168.1.5:3000',
      success(res) {
        if (!res.confirm || !res.content) return;
        try {
          const url = config.setBaseUrl(res.content);
          self.setData({ baseUrl: url, user: null });
          getApp().refreshMe().then(() => self.syncFromApp());
          wx.showToast({ title: '地址已更新', icon: 'none' });
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      },
    });
  },

  logout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后需要重新输入用户名和密码，确定吗？',
      confirmColor: '#c94f3d',
      success: async (res) => {
        if (!res.confirm) return;
        await getApp().logout();
        this.setData({
          user: null,
          unread: 0,
          pendingApps: 0,
          favCount: 0,
          counts: { orders: 0, applications: 0, sales: 0, favorites: 0 },
        });
        wx.showToast({ title: '已退出登录', icon: 'none' });
      },
    });
  },

  about() {
    wx.showModal({
      title: '关于拾集',
      content:
        '拾集 · 校园二手集市（小程序版 v1.1）\n只属于本校同学的二手交易平台。\n服务端：' +
        config.getBaseUrl() +
        '\n\n数据仅用于校内演示，交易请当面验货。',
      showCancel: false,
    });
  },
});
