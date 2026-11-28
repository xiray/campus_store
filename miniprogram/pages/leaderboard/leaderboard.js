const api = require('../../utils/api');
const fmt = require('../../utils/format');
const themeUtil = require('../../utils/theme');

Page({
  data: {
    theme: 'light',
    isDark: false,
    users: [],
    loading: true,
    error: '',
  },

  onShow() {
    themeUtil.useTheme(this);
    this.loadBoard();
  },

  onPullDownRefresh() {
    this.loadBoard().then(() => wx.stopPullDownRefresh());
  },

  async loadBoard() {
    try {
      const d = await api.get('/api/leaderboard');
      const users = (d.users || []).map((u) =>
        Object.assign({}, u, {
          initial: fmt.initial(u),
          starsText: fmt.stars(u.reputation),
          repText: u.reputation ? Number(u.reputation).toFixed(1) : '—',
        })
      );
      this.setData({ users, loading: false, error: '' });
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },
});
