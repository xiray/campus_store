const api = require('../../utils/api');
const fmt = require('../../utils/format');
const image = require('../../utils/image');
const themeUtil = require('../../utils/theme');

const DAYS = [
  { value: 0, label: '全部时间' },
  { value: 1, label: '今天' },
  { value: 3, label: '3 天内' },
  { value: 7, label: '一周内' },
  { value: 30, label: '一个月内' },
];

const SORTS = [
  { key: 'rep', label: '信誉优先' },
  { key: 'new', label: '最新' },
  { key: 'price-asc', label: '价格 ↑' },
  { key: 'price-desc', label: '价格 ↓' },
];

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    keyword: '',
    feed: { q: '', category: '全部', sort: 'rep', days: 0, minPrice: '', maxPrice: '', page: 1, cursor: '' },
    categories: [],
    catChips: [],
    sorts: SORTS,
    daysOptions: DAYS,
    stats: [],
    items: [],
    skeletons: [1, 2, 3, 4],
    total: 0,
    hasMore: false,
    loading: true,
    loadingMore: false,
    loadError: '',
    filterOpen: false,
    draft: { days: 0, minPrice: '', maxPrice: '' },
    activeFilterCount: 0,
    pageAnim: 'page-enter-a',
  },

  onLoad() {
    this.loadFeed(true);
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    app.syncTabBar();
    const pageAnim = this.data.pageAnim === 'page-enter-a' ? 'page-enter-b' : 'page-enter-a';
    this.setData({ user: app.globalData.user, pageAnim });
    if (this._loaded) {
      app.refreshMe().then(() => this.setData({ user: app.globalData.user }));
      if (app.globalData.feedDirty) {
        app.globalData.feedDirty = false;
        // tabBar 动画进行时别立刻清空列表重渲染，等切换动画结束再拉数据
        const since = Date.now() - (app.globalData.tabSwitchAt || 0);
        const wait = since < 320 ? 320 - since : 0;
        setTimeout(() => this.loadFeed(true), wait);
      }
    }
  },

  onPullDownRefresh() {
    this.loadFeed(true);
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loadingMore && !this.data.loading) {
      this.loadFeed(false);
    }
  },

  async loadFeed(reset) {
    if (this._loading) return;
    this._loading = true;
    const f = this.data.feed;
    const page = reset ? 1 : (this.data.feed.page || 1) + 1;
    const cursor = reset ? '' : f.cursor || '';
    this.setData(
      reset
        ? { loading: true, items: [], loadError: '', hasMore: false }
        : { loadingMore: true }
    );
    try {
      const query = {
        q: f.q,
        category: f.category === '全部' ? '' : f.category,
        sort: f.sort,
        days: f.days || 0,
        minPrice: f.minPrice || '',
        maxPrice: f.maxPrice || '',
        size: 12,
      };
      // 新接口用游标翻页：翻页期间有新商品上架也不会重复/漏项；首屏不传游标
      if (cursor) query.cursor = cursor;
      const d = await api.get('/api/feed', query);
      const items = await image.localizeItems((d.items || []).map(fmt.decorateItem), ['cover']);
      const counts = {};
      (d.catStats || []).forEach((c) => {
        counts[c.name] = c.count;
      });
      const catChips = (d.categories || [])
        .filter((c) => c !== '全部')
        .map((name) => ({ name, count: counts[name] || 0 }));
      const sum = d.summary || {};
      // 兜底去重：同一 id 已在列表里就不追加（游标分页正常情况下不会重复）
      const seen = {};
      (reset ? [] : this.data.items).forEach((it) => {
        seen[it.id] = true;
      });
      const fresh = items.filter((it) => !seen[it.id]);
      this.setData({
        items: reset ? items : this.data.items.concat(fresh),
        total: d.total || 0,
        hasMore: !!d.hasMore && !!d.nextCursor,
        catChips,
        categories: d.categories || [],
        summary: sum,
        stats: [
          { value: sum.items || 0, label: '在架闲置', accent: true },
          { value: sum.users || 0, label: '注册同学' },
          { value: sum.orders || 0, label: '成交订单' },
          { value: sum.pending || 0, label: '等待审批' },
        ],
        'feed.page': d.page || page,
        'feed.cursor': d.nextCursor || '',
        loading: false,
        loadingMore: false,
        loadError: '',
      });
      this._loaded = true;
    } catch (e) {
      this.setData({ loading: false, loadingMore: false, loadError: e.message });
      if (this.data.items.length) {
        wx.showToast({ title: e.message, icon: 'none' });
      }
    } finally {
      this._loading = false;
      wx.stopPullDownRefresh();
    }
  },

  retry() {
    this.loadFeed(true);
  },

  onLoadMore() {
    if (this.data.hasMore && !this.data.loadingMore) this.loadFeed(false);
  },

  /* ---------------- 搜索 / 筛选 ---------------- */

  onSearchInput(e) {
    this.setData({ keyword: e.detail.value });
  },

  onSearchConfirm() {
    const q = (this.data.keyword || '').trim();
    this.setData({ 'feed.q': q, 'feed.page': 1, 'feed.cursor': '' });
    this.loadFeed(true);
  },

  onSearchClear() {
    this.setData({ keyword: '', 'feed.q': '', 'feed.page': 1, 'feed.cursor': '' });
    this.loadFeed(true);
  },

  onCategory(e) {
    const name = e.currentTarget.dataset.name;
    if (name === this.data.feed.category) return;
    this.setData({ 'feed.category': name, 'feed.page': 1, 'feed.cursor': '' });
    this.loadFeed(true);
  },

  onSort(e) {
    const key = e.currentTarget.dataset.key;
    if (key === this.data.feed.sort) return;
    this.setData({ 'feed.sort': key, 'feed.page': 1, 'feed.cursor': '' });
    this.loadFeed(true);
  },

  openFilter() {
    this.setData({
      filterOpen: true,
      draft: {
        days: this.data.feed.days || 0,
        minPrice: this.data.feed.minPrice || '',
        maxPrice: this.data.feed.maxPrice || '',
      },
    });
  },

  closeFilter() {
    this.setData({ filterOpen: false });
  },

  onFilterDay(e) {
    this.setData({ 'draft.days': Number(e.currentTarget.dataset.value) || 0 });
  },

  onPriceInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['draft.' + field]: e.detail.value });
  },

  applyFilter() {
    const d = this.data.draft;
    const min = d.minPrice === '' ? '' : Number(d.minPrice);
    const max = d.maxPrice === '' ? '' : Number(d.maxPrice);
    if (min !== '' && (!Number.isFinite(min) || min < 0)) {
      return wx.showToast({ title: '最低价填写有误', icon: 'none' });
    }
    if (max !== '' && (!Number.isFinite(max) || max < 0)) {
      return wx.showToast({ title: '最高价填写有误', icon: 'none' });
    }
    if (min !== '' && max !== '' && min > max) {
      return wx.showToast({ title: '最低价不能高于最高价', icon: 'none' });
    }
    const count = (d.days ? 1 : 0) + (min !== '' ? 1 : 0) + (max !== '' ? 1 : 0);
    this.setData({
      filterOpen: false,
      activeFilterCount: count,
      'feed.days': d.days || 0,
      'feed.minPrice': d.minPrice,
      'feed.maxPrice': d.maxPrice,
      'feed.page': 1,
      'feed.cursor': '',
    });
    this.loadFeed(true);
  },

  resetDraft() {
    this.setData({ draft: { days: 0, minPrice: '', maxPrice: '' } });
  },

  clearFilters() {
    this.setData({
      keyword: '',
      filterOpen: false,
      activeFilterCount: 0,
      feed: { q: '', category: '全部', sort: 'rep', days: 0, minPrice: '', maxPrice: '', page: 1, cursor: '' },
    });
    this.loadFeed(true);
  },

  /* ---------------- 导航 ---------------- */

  goPublish() {
    wx.switchTab({ url: '/pages/publish/publish' });
  },

  goLeaderboard() {
    wx.navigateTo({ url: '/pages/leaderboard/leaderboard' });
  },

  goGuide() {
    wx.navigateTo({ url: '/pages/guide/guide' });
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  onFavoriteChange(e) {
    const { id, favorite } = e.detail;
    const items = this.data.items.map((it) =>
      it.id === id ? Object.assign({}, it, { favOn: favorite, favorite }) : it
    );
    this.setData({ items });
  },
});
