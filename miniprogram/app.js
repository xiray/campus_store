/* 拾集 · 校园二手集市 · 微信小程序 */
const api = require('./utils/api');

const THEME_BG = { light: '#f7f5f0', dark: '#0f1412' };

App({
  globalData: {
    user: null,
    unread: 0,
    pendingApps: 0,
    favCount: 0,
    byType: {},
    theme: 'light',
    booted: false,
    pollTimer: null,
    tabAnim: null,
    tabSwitchAt: 0,
  },

  onLaunch() {
    const theme = wx.getStorageSync('mp_theme') === 'dark' ? 'dark' : 'light';
    this.globalData.theme = theme;
    this.applyChrome(theme);
    this.refreshMe().then(() => {
      this.globalData.booted = true;
      if (this.globalData.user) this.startPoll();
    });
  },

  onShow() {
    if (this.globalData.user) this.startPoll();
  },

  onHide() {
    this.stopPoll();
  },

  /* ---------------- 外观 ---------------- */

  applyChrome(theme) {
    const dark = theme === 'dark';
    const bg = THEME_BG[dark ? 'dark' : 'light'];
    wx.setNavigationBarColor({
      frontColor: dark ? '#ffffff' : '#000000',
      backgroundColor: bg,
      animation: { duration: 180 },
      fail() {},
    });
    wx.setBackgroundColor({
      backgroundColor: bg,
      backgroundColorTop: bg,
      backgroundColorBottom: bg,
      fail() {},
    });
    wx.setBackgroundTextStyle({
      textStyle: dark ? 'light' : 'dark',
      fail() {},
    });
  },

  setTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    this.globalData.theme = next;
    wx.setStorageSync('mp_theme', next);
    this.applyChrome(next);
    this.syncTabBar();
    return next;
  },

  /* ---------------- 自定义 tabBar ---------------- */

  tabBarOf() {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    return page && typeof page.getTabBar === 'function' ? page.getTabBar() : null;
  },

  syncTabBar(selected) {
    const bar = this.tabBarOf();
    if (!bar) return;
    if (typeof bar.syncFromPage === 'function') {
      bar.syncFromPage();
      return;
    }
    const data = {
      dark: this.globalData.theme === 'dark',
      badge: this.globalData.unread || 0,
    };
    if (typeof selected === 'number') data.selected = selected;
    bar.setData(data);
  },

  /* ---------------- 会话 ---------------- */

  async refreshMe() {
    let d;
    try {
      d = await api.get('/api/me');
    } catch (e) {
      this.globalData.user = null;
      return null;
    }
    if (d && d.user) {
      this.globalData.user = d.user;
      this.globalData.unread = d.unread || 0;
      this.globalData.favCount = d.favCount || 0;
      this.updateBadge(this.globalData.unread);
    } else {
      api.clearToken();
      this.globalData.user = null;
      this.globalData.unread = 0;
      this.globalData.favCount = 0;
      this.updateBadge(0);
    }
    return this.globalData.user;
  },

  setSession(token, user) {
    if (token) wx.setStorageSync('mp_token', token);
    this.globalData.user = user || null;
    this.globalData.feedDirty = true;
    this.startPoll();
    this.refreshMe();
    this.loadNotices().catch(() => {});
  },

  async logout() {
    try {
      await api.post('/api/logout');
    } catch (e) {}
    api.clearToken();
    this.stopPoll();
    this.globalData.user = null;
    this.globalData.unread = 0;
    this.globalData.pendingApps = 0;
    this.globalData.favCount = 0;
    this.globalData.byType = {};
    this.updateBadge(0);
  },

  /* ---------------- 通知 ---------------- */

  async loadNotices() {
    if (!this.globalData.user) return null;
    const d = await api.get('/api/notifications');
    this.globalData.unread = d.unread || 0;
    this.globalData.pendingApps = d.pendingApps || 0;
    this.globalData.byType = d.byType || {};
    this.updateBadge(this.globalData.unread);
    return d;
  },

  updateBadge(n) {
    const bar = this.tabBarOf();
    const value = n || 0;
    if (bar && bar.data && bar.data.badge !== value) bar.setData({ badge: value });
  },

  startPoll() {
    this.stopPoll();
    if (!this.globalData.user) return;
    this.globalData.pollTimer = setInterval(() => {
      this.loadNotices().catch(() => {});
    }, 15000);
  },

  stopPoll() {
    if (this.globalData.pollTimer) {
      clearInterval(this.globalData.pollTimer);
      this.globalData.pollTimer = null;
    }
  },

  /* ---------------- 登录守卫 ---------------- */

  requireLogin(nextUrl) {
    if (this.globalData.user) return true;
    const suffix = nextUrl ? '?next=' + encodeURIComponent(nextUrl) : '';
    wx.navigateTo({ url: '/pages/auth/auth' + suffix });
    return false;
  },
});
