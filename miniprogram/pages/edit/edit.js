const api = require('../../utils/api');
const fmt = require('../../utils/format');
const config = require('../../utils/config');
const image = require('../../utils/image');
const themeUtil = require('../../utils/theme');

const DEFAULT_CATEGORIES = ['数码', '书籍', '服装', '文具', '生活', '运动', '乐器', '其他'];
const CONDITIONS = [5, 6, 7, 8, 9, 10];

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    id: '',
    loading: true,
    error: '',
    categories: DEFAULT_CATEGORIES,
    conditions: CONDITIONS.map((n) => ({ value: n, text: fmt.COND_TEXT[n] })),
    images: [],
    title: '',
    description: '',
    condition: 8,
    conditionText: fmt.COND_TEXT[8],
    stock: 1,
    soldCount: 0,
    price: '',
    category: '其他',
    uploadingCount: 0,
    submitting: false,
  },

  onLoad(options) {
    this.setData({ id: (options && options.id) || '' });
    this.loadItem();
    this.loadCategories();
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    wx.nextTick(() => {
      const slide = this.selectComponent('#editSlide');
      if (slide) slide.reset();
    });
  },

  async loadCategories() {
    try {
      const d = await api.get('/api/categories');
      const list = (d.categories || []).filter((c) => c !== '全部');
      if (list.length) this.setData({ categories: list });
    } catch (e) {}
  },

  async loadItem() {
    if (!this.data.id) return this.setData({ loading: false, error: '缺少商品编号' });
    try {
      const d = await api.get('/api/items/' + this.data.id);
      const item = d.item;
      if (!item) throw new Error('商品不存在或已被删除');
      if (!item.mine) throw new Error('这不是你发布的闲置');
      if (item.status === 'removed') throw new Error('已下架的闲置不能编辑，请重新发布');
      const soldCount = Math.max(0, (Number(item.qty) || 0) - (Number(item.stock) || 0));
      const images = await Promise.all(
        (item.images || []).map(async (src) => ({
          url: src,
          path: await image.localize(config.resolveImage(src)),
          loading: false,
        }))
      );
      this.setData({
        loading: false,
        error: '',
        images,
        title: item.title,
        description: item.description,
        condition: item.condition,
        conditionText: fmt.COND_TEXT[item.condition] || '',
        stock: item.stock,
        soldCount,
        price: String(item.price),
        category: item.category,
      });
      wx.setNavigationBarTitle({ title: '编辑 · ' + item.title });
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.switchTab({ url: '/pages/me/me' });
  },

  /* ---------------- 图片 ---------------- */

  chooseImages() {
    const remain = 5 - this.data.images.length;
    if (remain <= 0) return wx.showToast({ title: '最多保留 5 张图片', icon: 'none' });
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const list = (res.tempFiles || []).map((f) => ({ path: f.tempFilePath, url: '', loading: true }));
        if (!list.length) return;
        const start = this.data.images.length;
        this.setData({ images: this.data.images.concat(list) });
        list.forEach((_, i) => this.uploadOne(start + i));
      },
      fail: (e) => {
        if (e && e.errMsg && e.errMsg.indexOf('cancel') < 0) {
          wx.showToast({ title: '选择图片失败', icon: 'none' });
        }
      },
    });
  },

  async uploadOne(index) {
    const entry = this.data.images[index];
    if (!entry) return;
    const path = entry.path;
    this.setData({ uploadingCount: this.data.uploadingCount + 1 });
    try {
      const url = await api.uploadImage(path);
      const images = this.data.images.map((im) =>
        im.path === path ? Object.assign({}, im, { url, loading: false }) : im
      );
      this.setData({ images });
    } catch (e) {
      const images = this.data.images.map((im) =>
        im.path === path ? Object.assign({}, im, { loading: false, failed: true }) : im
      );
      this.setData({ images });
      wx.showToast({ title: e.message, icon: 'none' });
    } finally {
      this.setData({ uploadingCount: Math.max(0, this.data.uploadingCount - 1) });
    }
  },

  removeImage(e) {
    const index = Number(e.currentTarget.dataset.index);
    const images = this.data.images.slice();
    images.splice(index, 1);
    this.setData({ images });
  },

  previewImage(e) {
    const index = Number(e.currentTarget.dataset.index);
    const urls = this.data.images.map((im) => im.path).filter(Boolean);
    if (!urls.length) return;
    wx.previewImage({ urls, current: urls[index] || urls[0] });
  },

  /* ---------------- 表单 ---------------- */

  onTitleInput(e) {
    this.setData({ title: e.detail.value });
  },

  onDescInput(e) {
    this.setData({ description: e.detail.value });
  },

  onCondition(e) {
    const value = Number(e.detail.value);
    this.setData({ condition: value, conditionText: fmt.COND_TEXT[value] || '' });
  },

  onQuickCondition(e) {
    const value = Number(e.currentTarget.dataset.value);
    this.setData({ condition: value, conditionText: fmt.COND_TEXT[value] || '' });
  },

  onCategory(e) {
    this.setData({ category: e.currentTarget.dataset.name });
  },

  stepStock(e) {
    const step = Number(e.currentTarget.dataset.step) || 0;
    const stock = Math.max(0, Math.min(99, this.data.stock + step));
    this.setData({ stock });
  },

  onStockInput(e) {
    const stock = Math.max(0, Math.min(99, Math.floor(Number(e.detail.value) || 0)));
    this.setData({ stock });
  },

  onPriceInput(e) {
    this.setData({ price: e.detail.value });
  },

  /* ---------------- 保存 ---------------- */

  async saveConfirm() {
    if (this.data.submitting) return;
    const { images, title, description, price, category, condition, stock } = this.data;
    if (!images.length) return this.failSave('至少保留一张图片');
    if (images.some((im) => !im.url)) return this.failSave('图片还在上传，稍等一下');
    if (!title.trim()) return this.failSave('给商品起个名字吧');
    if (!description.trim()) return this.failSave('写点描述，让同学更了解它');
    const priceNum = Number(price);
    if (!Number.isFinite(priceNum) || priceNum <= 0) return this.failSave('价格填写有误');

    this.setData({ submitting: true });
    try {
      await api.put('/api/items/' + this.data.id, {
        title: title.trim(),
        description: description.trim(),
        condition,
        stock,
        price: priceNum,
        category,
        images: images.map((im) => im.url),
      });
      getApp().globalData.feedDirty = true;
      this.setData({ submitting: false });
      wx.showToast({ title: '已保存修改', icon: 'success' });
      setTimeout(() => this.goBack(), 500);
    } catch (e) {
      this.setData({ submitting: false });
      const slide = this.selectComponent('#editSlide');
      if (slide) slide.fail();
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  failSave(msg) {
    const slide = this.selectComponent('#editSlide');
    if (slide) slide.fail();
    wx.showToast({ title: msg, icon: 'none' });
  },
});
