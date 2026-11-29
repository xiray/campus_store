const api = require('../../utils/api');
const fmt = require('../../utils/format');
const image = require('../../utils/image');
const themeUtil = require('../../utils/theme');

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    items: [],
    skeletons: [1, 2],
    loading: true,
    error: '',
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.user) this.loadFavorites();
  },

  onPullDownRefresh() {
    this.loadFavorites().then(() => wx.stopPullDownRefresh());
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  async loadFavorites() {
    if (!this.data.loading) this.setData({ loading: true });
    try {
      const d = await api.get('/api/favorites');
      const items = await image.localizeItems((d.items || []).map(fmt.decorateItem), ['cover']);
      const app = getApp();
      app.globalData.favCount = d.count || items.length;
      this.setData({ items, loading: false, error: '' });
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  onFavoriteChange(e) {
    if (e.detail.favorite) return;
    const items = this.data.items.filter((it) => it.id !== e.detail.id);
    const app = getApp();
    app.globalData.favCount = items.length;
    this.setData({ items });
  },
});
