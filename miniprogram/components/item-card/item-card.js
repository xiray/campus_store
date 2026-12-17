const api = require('../../utils/api');
const image = require('../../utils/image');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    item: { type: Object, value: null },
  },
  data: {
    fav: false,
    coverFailed: false,
    localCover: '',
    useOriginalCover: false,
    pressing: false,
    glow: { show: false, x: 0, y: 0 },
  },
  observers: {
    item(item) {
      if (!item) return;
      this._localizing = false;
      this.setData({ fav: !!item.favOn, coverFailed: false, localCover: '', useOriginalCover: false });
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
      const item = this.data.item || {};
      // 缩略图加载失败先回退到原图（老图没有缩略图时两者相同）
      if (!this.data.useOriginalCover && item.coverFull && item.coverFull !== item.cover) {
        this.setData({ useOriginalCover: true, localCover: '' });
        return;
      }
      const current = this.data.useOriginalCover && item.coverFull ? item.coverFull : item.cover;
      // 真机上新版基础库不加载 http:// 图片，先试着下载成本地临时文件再显示
      if (this._localizing || !image.isHttp(current)) {
        this.setData({ coverFailed: true });
        return;
      }
      this._localizing = true;
      image
        .localize(current)
        .then((path) => {
          if (path && path !== current) this.setData({ localCover: path, coverFailed: false });
          else this.setData({ coverFailed: true });
        })
        .catch(() => this.setData({ coverFailed: true }));
    },
    onTouchStart(e) {
      if (!e.touches || !e.touches.length) return;
      clearTimeout(this._glowTimer);
      this._point = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      this._start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      this.setData({ pressing: true, glow: { show: false, x: 0, y: 0 } });
      const self = this;
      wx.createSelectorQuery()
        .in(this)
        .select('.icard-media')
        .boundingClientRect((rect) => {
          if (!rect) return;
          self._mediaRect = rect;
          self.moveGlow(self._point.x, self._point.y, true);
        })
        .exec();
    },
    onTouchMove(e) {
      if (!this.data.pressing || !e.touches || !e.touches.length) return;
      const x = e.touches[0].clientX;
      const y = e.touches[0].clientY;
      // 手指主要在做纵向滚动时取消按压态，避免列表滚动时卡片浮起
      if (this._start && Math.abs(y - this._start.y) > 12 && Math.abs(y - this._start.y) > Math.abs(x - this._start.x)) {
        this.cancelPress();
        return;
      }
      this._point = { x, y };
      this.moveGlow(x, y, false);
    },
    moveGlow(x, y, force) {
      const rect = this._mediaRect;
      if (!rect) return;
      const now = Date.now();
      if (!force && now - (this._lastGlow || 0) < 36) return;
      this._lastGlow = now;
      this.setData({ glow: { show: true, x: x - rect.left, y: y - rect.top } });
    },
    cancelPress() {
      clearTimeout(this._glowTimer);
      this._glowTimer = setTimeout(() => this.setData({ 'glow.show': false }), 120);
      this.setData({ pressing: false });
    },
    onTouchEnd() {
      this.cancelPress();
    },
  },
});
