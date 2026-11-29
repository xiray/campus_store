const api = require('../../utils/api');
const fmt = require('../../utils/format');
const image = require('../../utils/image');
const themeUtil = require('../../utils/theme');

Page({
  data: {
    theme: 'light',
    isDark: false,
    id: '',
    user: null,
    mine: false,
    stats: { listed: 0, sold: 0, bought: 0, reviews: 0 },
    items: [],
    reviews: [],
    loading: true,
    error: '',
  },

  onLoad(options) {
    this.setData({ id: (options && options.id) || '' });
    this.loadUser();
  },

  onShow() {
    themeUtil.useTheme(this);
  },

  onPullDownRefresh() {
    this.loadUser().then(() => wx.stopPullDownRefresh());
  },

  async loadUser() {
    if (!this.data.id) return this.setData({ loading: false, error: '缺少同学编号' });
    if (!this.data.loading) this.setData({ loading: true });
    try {
      const d = await api.get('/api/users/' + this.data.id);
      const u = d.user || {};
      this.setData({
        user: Object.assign({}, u, {
          initial: fmt.initial(u),
          starsText: fmt.stars(u.reputation),
          repText: fmt.repText(u),
          joinedText: u.joinedAt ? new Date(u.joinedAt).getFullYear() + ' 年加入' : '',
        }),
        mine: !!d.mine,
        stats: d.stats || { listed: 0, sold: 0, bought: 0, reviews: 0 },
        items: await image.localizeItems((d.items || []).map(fmt.decorateItem), ['cover']),
        reviews: (d.reviews || []).map((r) =>
          Object.assign({}, r, {
            starsText: '★'.repeat(r.score || 0) + '☆'.repeat(5 - (r.score || 0)),
            timeText: fmt.timeAgo(r.at),
            raterInitial: fmt.initial(r.rater),
            raterColor: (r.rater && r.rater.color) || '#188a5a',
            raterName: (r.rater && r.rater.realName) || '同学',
          })
        ),
        loading: false,
        error: '',
      });
      wx.setNavigationBarTitle({ title: (u.realName || '同学') + ' · 主页' });
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  goItem(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: '/pages/detail/detail?id=' + id });
  },

  goBusiness() {
    wx.navigateTo({ url: '/pages/business/business' });
  },

  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.switchTab({ url: '/pages/index/index' });
  },

  onFavoriteChange(e) {
    const { id, favorite } = e.detail;
    const items = this.data.items.map((it) =>
      it.id === id ? Object.assign({}, it, { favOn: favorite, favorite }) : it
    );
    this.setData({ items });
  },

  onShareAppMessage() {
    const u = this.data.user;
    return {
      title: (u ? u.realName : '同学') + ' 的校园闲置 · 拾集',
      path: '/pages/user/user?id=' + this.data.id,
    };
  },
});
