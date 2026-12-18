const api = require('../../utils/api');
const fmt = require('../../utils/format');
const themeUtil = require('../../utils/theme');

const DEFAULT_CATEGORIES = ['数码', '书籍', '服装', '文具', '生活', '运动', '乐器', '其他'];
const CONDITIONS = [5, 6, 7, 8, 9, 10];

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    categories: DEFAULT_CATEGORIES,
    conditions: CONDITIONS.map((n) => ({ value: n, text: fmt.COND_TEXT[n] })),
    images: [],
    title: '',
    description: '',
    condition: 8,
    conditionText: fmt.COND_TEXT[8],
    qty: 1,
    price: '',
    category: '其他',
    uploadingCount: 0,
    aiBusy: false,
    aiState: '',
    submitting: false,
    pageAnim: 'page-enter-a',
  },

  onLoad() {
    // 记录上一次由 AI 按钮填入的字段值，用来区分「用户自己写的」和「AI 写的」
    this._aiFilled = {};
    this.loadCategories();
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    app.syncTabBar();
    const pageAnim = this.data.pageAnim === 'page-enter-a' ? 'page-enter-b' : 'page-enter-a';
    this.setData({ user: app.globalData.user, pageAnim });
    wx.nextTick(() => {
      const slide = this.selectComponent('#publishSlide');
      if (slide) slide.reset();
    });
  },

  async loadCategories() {
    try {
      const d = await api.get('/api/categories');
      const list = (d.categories || []).filter((c) => c !== '全部');
      if (list.length) {
        this.setData({ categories: list });
        if (list.indexOf(this.data.category) < 0) this.setData({ category: list[0] });
      }
    } catch (e) {}
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  /* ---------------- 图片 ---------------- */

  chooseImages() {
    const remain = 5 - this.data.images.length;
    if (remain <= 0) return wx.showToast({ title: '最多上传 5 张图片', icon: 'none' });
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

  /* ---------------- AI ---------------- */

  // 只在用户点按钮时生成：上传/换图/失焦都不再自动调用 AI
  onAiTap() {
    this.runAI();
  },

  async runAI() {
    if (this.data.aiBusy) return;
    const first = this.data.images[0];
    if (!first) return wx.showToast({ title: '先上传一张商品图片', icon: 'none' });
    this.setData({ aiBusy: true, aiState: '正在看图片，生成名称、价格、分类和描述…' });
    try {
      const image = await api.imageToDataUrl(first.path);
      // 旧图 AI 填的名称/分类不再当作提示词发给服务端，避免换图后结果仍被旧商品带偏；
      // 用户自己输入或选择的仍然作为参考。
      const aiFilled = this._aiFilled || {};
      const titleHint = aiFilled.title === this.data.title ? '' : (this.data.title || '').trim();
      const categoryHint = aiFilled.category === this.data.category ? '' : this.data.category;
      const r = await api.post('/api/ai/describe', {
        image,
        title: titleHint,
        category: categoryHint,
        condition: this.data.condition,
      });
      if (r.reason === 'blocked' || r.blocked) {
        const msg = r.error || '这个内容不能发布，请换一件合规的闲置';
        this.setData({ aiState: msg });
        wx.showToast({ title: msg, icon: 'none' });
        return;
      }
      const patch = {};
      // 用户明确点了按钮：按当前第一张图重新填写，覆盖旧内容
      if (r.title) patch.title = r.title;
      if (r.price != null) patch.price = String(r.price);
      if (r.description) patch.description = r.description;
      // AI 也会挑一个分类，选中的分类会同步高亮；后面手动点分类可以再改
      if (r.category && this.data.categories.indexOf(r.category) >= 0) patch.category = r.category;
      this.setData(patch);
      this._aiFilled = Object.assign({}, this._aiFilled || {}, patch);

      let state = '已生成名称、价格、描述和分类，可以直接修改';
      if (!r.ok) {
        if (r.reason === 'unconfigured') state = 'AI 未配置，已用模板生成，可自行修改';
        else if (r.reason === 'unclear') state = '图片不太清晰，已用模板生成，可自行修改';
        else state = 'AI 暂时不可用，已用模板生成，可自行修改';
      }
      this.setData({ aiState: state });
    } catch (e) {
      this.setData({ aiState: 'AI 调用失败，可以先自己填写' });
    } finally {
      this.setData({ aiBusy: false });
    }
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

  stepQty(e) {
    const step = Number(e.currentTarget.dataset.step) || 0;
    const qty = Math.max(1, Math.min(99, this.data.qty + step));
    this.setData({ qty });
  },

  onQtyInput(e) {
    const qty = Math.max(1, Math.min(99, Math.floor(Number(e.detail.value) || 1)));
    this.setData({ qty });
  },

  onPriceInput(e) {
    this.setData({ price: e.detail.value });
  },

  /* ---------------- 发布 ---------------- */

  async publishConfirm() {
    if (this.data.submitting) return;
    const app = getApp();
    if (!app.globalData.user) return this.goAuth();
    const { images, title, description, price, category, condition, qty } = this.data;
    if (!images.length) {
      return this.failPublish('至少上传一张图片');
    }
    if (images.some((im) => !im.url)) {
      return this.failPublish('图片还在上传，稍等一下');
    }
    if (!title.trim()) return this.failPublish('给商品起个名字吧');
    if (!description.trim()) return this.failPublish('写点描述，或者点一下 AI 生成');
    const priceNum = Number(price);
    if (!Number.isFinite(priceNum) || priceNum <= 0) return this.failPublish('价格填写有误');

    this.setData({ submitting: true });
    try {
      const r = await api.post('/api/items', {
        title: title.trim(),
        description: description.trim(),
        condition,
        qty,
        price: priceNum,
        category,
        images: images.map((im) => im.url),
      });
      app.globalData.feedDirty = true;
      this._aiFilled = {};
      this.setData(
        {
          submitting: false,
          images: [],
          title: '',
          description: '',
          price: '',
          condition: 8,
          conditionText: fmt.COND_TEXT[8],
          qty: 1,
          aiState: '',
          uploadingCount: 0,
        },
        () => {
          const slide = this.selectComponent('#publishSlide');
          if (slide) slide.reset();
        }
      );
      wx.showToast({ title: '已上架', icon: 'success' });
      setTimeout(() => {
        wx.navigateTo({ url: '/pages/detail/detail?id=' + r.item.id });
      }, 450);
    } catch (e) {
      this.setData({ submitting: false });
      const slide = this.selectComponent('#publishSlide');
      if (slide) slide.fail();
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  failPublish(msg) {
    const slide = this.selectComponent('#publishSlide');
    if (slide) slide.fail();
    wx.showToast({ title: msg, icon: 'none' });
  },
});
