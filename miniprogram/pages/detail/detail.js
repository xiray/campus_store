const api = require('../../utils/api');
const fmt = require('../../utils/format');
const image = require('../../utils/image');
const themeUtil = require('../../utils/theme');

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    id: '',
    item: null,
    sellerCard: null,
    more: [],
    loading: true,
    error: '',
    activeImage: 0,
    applyOpen: false,
    qty: 1,
    note: '',
    applyTotal: '',
    submitting: false,
    favBusy: false,
    fly: { show: false, left: 0, top: 0, size: 100, cover: '', animation: null },
    flyTarget: false,
  },

  onLoad(options) {
    const id = (options && options.id) || '';
    this.setData({ id });
    this.loadItem();
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (this._loaded) this.loadItem(true);
  },

  onPullDownRefresh() {
    this.loadItem(true).then(() => wx.stopPullDownRefresh());
  },

  async loadItem(silent) {
    if (!this.data.id) return;
    if (!silent) this.setData({ loading: true, error: '' });
    try {
      const d = await api.get('/api/items/' + this.data.id);
      const item = fmt.decorateItem(d.item);
      const images = await image.localizeList(item.images || []);
      const cover = images[0] || (await image.localize(item.cover));
      const more = await image.localizeItems((d.more || []).map(fmt.decorateItem), ['cover']);
      const card = d.sellerCard || {};
      this.setData({
        item: Object.assign({}, item, { images, cover }),
        sellerCard: Object.assign({}, card, {
          initial: fmt.initial(card),
          starsText: fmt.stars(card.reputation),
          repText: fmt.repText(card),
        }),
        more,
        loading: false,
        error: '',
        activeImage: 0,
      });
      this._loaded = true;
      wx.setNavigationBarTitle({ title: item.title || '商品详情' });
    } catch (e) {
      this._loaded = true;
      this.setData({ loading: false, error: e.message });
    }
  },

  onSwiperChange(e) {
    this.setData({ activeImage: e.detail.current });
  },

  previewImage(e) {
    const item = this.data.item;
    if (!item || !item.images || !item.images.length) return;
    const index = Number(e.currentTarget.dataset.index) || 0;
    wx.previewImage({ urls: item.images, current: item.images[index] || item.images[0] });
  },

  goSeller() {
    const item = this.data.item;
    if (!item || !item.seller) return;
    wx.navigateTo({ url: '/pages/user/user?id=' + item.seller.id });
  },

  openInquiry() {
    const item = this.data.item;
    if (!item) return;
    const app = getApp();
    if (!app.requireLogin('/pages/detail/detail?id=' + item.id)) return;
    wx.navigateTo({ url: '/pages/chat/chat?item=' + item.id });
  },

  noop() {},

  back() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.switchTab({ url: '/pages/index/index' });
  },

  async toggleFav() {
    const app = getApp();
    if (!app.requireLogin()) return;
    if (this.data.favBusy) return;
    const item = this.data.item;
    this.setData({ favBusy: true });
    try {
      const r = await api.post('/api/favorites/' + item.id);
      this.setData({
        'item.favorite': !!r.favorite,
        'item.favOn': !!r.favorite,
      });
      if (r.favorite) app.globalData.favCount = (app.globalData.favCount || 0) + 1;
      else app.globalData.favCount = Math.max(0, (app.globalData.favCount || 0) - 1);
      app.globalData.feedDirty = true;
      wx.showToast({ title: r.favorite ? '已加入收藏' : '已取消收藏', icon: 'none' });
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    } finally {
      this.setData({ favBusy: false });
    }
  },

  openApply() {
    const app = getApp();
    const item = this.data.item;
    if (!item) return;
    if (!app.requireLogin('/pages/detail/detail?id=' + item.id)) return;
    this.setData(
      {
        applyOpen: true,
        qty: 1,
        note: '',
        submitting: false,
        applyTotal: fmt.money(item.price),
      },
      () => {
        const slide = this.selectComponent('#applySlide');
        if (slide) slide.reset();
      }
    );
  },

  closeApply() {
    if (this.data.submitting) return;
    this.setData({ applyOpen: false });
  },
  updateApplyTotal() {
    const item = this.data.item;
    if (!item) return;
    this.setData({ applyTotal: fmt.money((Number(item.price) || 0) * this.data.qty) });
  },

  stepQty(e) {
    const step = Number(e.currentTarget.dataset.step) || 0;
    const stock = Math.max(1, Number(this.data.item && this.data.item.stock) || 1);
    const qty = Math.max(1, Math.min(stock, this.data.qty + step));
    this.setData({ qty });
    this.updateApplyTotal();
  },

  onQtyInput(e) {
    const stock = Math.max(1, Number(this.data.item && this.data.item.stock) || 1);
    const v = Math.max(1, Math.min(stock, Math.floor(Number(e.detail.value) || 1)));
    this.setData({ qty: v });
    this.updateApplyTotal();
  },

  onNoteInput(e) {
    this.setData({ note: e.detail.value });
  },

  async applyConfirm() {
    if (this.data.submitting) return;
    const item = this.data.item;
    this.setData({ submitting: true });
    try {
      await api.post('/api/applications', {
        itemId: item.id,
        qty: this.data.qty,
        note: (this.data.note || '').trim(),
      });
      getApp().globalData.feedDirty = true;
      this.setData({ applyOpen: false, submitting: false });
      this.loadItem(true);
      setTimeout(() => this.playFly(), 60);
      setTimeout(() => wx.showToast({ title: '申请已提交，等卖家回复', icon: 'none' }), 760);
    } catch (e) {
      this.setData({ submitting: false });
      const slide = this.selectComponent('#applySlide');
      if (slide) slide.fail();
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  playFly() {
    const item = this.data.item;
    if (!item || !item.cover) return;
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const unit = info.windowWidth / 750;
    const size = Math.round(130 * unit);
    wx.createSelectorQuery()
      .select('.gallery')
      .boundingClientRect((rect) => {
        const visible = rect && rect.top >= 0 && rect.top < info.windowHeight;
        const startX = visible ? rect.left + rect.width / 2 - size / 2 : info.windowWidth / 2 - size / 2;
        const startY = visible
          ? Math.min(rect.top + rect.height / 2 - size / 2, info.windowHeight - size - 80)
          : info.windowHeight * 0.32;
        const endX = info.windowWidth - 100 * unit - size / 2;
        const endY = info.windowHeight - 260 * unit - size / 2;
        this.setData({
          fly: { show: true, left: startX, top: startY, size, cover: item.cover, animation: null },
          flyTarget: true,
        });
        setTimeout(() => {
          const anim = wx.createAnimation({
            duration: 620,
            timingFunction: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
          });
          anim.translate(endX - startX, endY - startY).scale(0.22).opacity(0.3).step();
          this.setData({ 'fly.animation': anim.export() });
        }, 30);
        clearTimeout(this._flyTimer);
        this._flyTimer = setTimeout(() => {
          this.setData({
            fly: { show: false, left: 0, top: 0, size, cover: '', animation: null },
            flyTarget: false,
          });
        }, 860);
      })
      .exec();
  },

  goOrders() {
    wx.navigateTo({ url: '/pages/orders/orders' });
  },

  goBusiness() {
    wx.navigateTo({ url: '/pages/business/business' });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  onFavoriteChange(e) {
    const { id, favorite } = e.detail;
    const more = this.data.more.map((it) =>
      it.id === id ? Object.assign({}, it, { favOn: favorite, favorite }) : it
    );
    this.setData({ more });
  },

  onShareAppMessage() {
    const item = this.data.item;
    return {
      title: item ? item.title + ' · ￥' + item.priceText : '拾集 · 校园二手集市',
      path: '/pages/detail/detail?id=' + (item ? item.id : ''),
    };
  },
});
