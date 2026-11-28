const api = require('../../utils/api');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    item: { type: Object, value: null },
  },
  data: {
    fav: false,
    coverFailed: false,
  },
  observers: {
    item(item) {
      if (!item) return;
      this.setData({ fav: !!item.favOn, coverFailed: false });
    },
  },
  methods: {
    onOpen() {
      const item = this.data.item;
      if (!item || !item.id) return;
      wx.navigateTo({ url: '/pages/detail/detail?id=' + item.id });
    },
    async onFav() {
      const app = getApp();
      if (!app.requireLogin()) return;
      const item = this.data.item;
      if (!item || !item.id) return;
      const next = !this.data.fav;
      this.setData({ fav: next });
      try {
        const r = await api.post('/api/favorites/' + item.id);
        this.setData({ fav: !!r.favorite });
        getApp().globalData.feedDirty = true;
        this.triggerEvent('favoritechange', { id: item.id, favorite: !!r.favorite });
        wx.showToast({ title: r.favorite ? '已收藏' : '已取消收藏', icon: 'none' });
      } catch (e) {
        this.setData({ fav: !next });
        wx.showToast({ title: e.message, icon: 'none' });
      }
    },
    onImgError() {
      this.setData({ coverFailed: true });
    },
  },
});
