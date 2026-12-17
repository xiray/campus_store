const api = require('../../utils/api');
const fmt = require('../../utils/format');
const image = require('../../utils/image');
const themeUtil = require('../../utils/theme');

const RATE_WORDS = { 1: '不太满意', 2: '有待改进', 3: '还行', 4: '挺不错', 5: '很棒的交易' };

function decorateSale(sale) {
  const item = fmt.decorateItem(sale.item) || {};
  const applications = (sale.applications || []).map((a) => {
    const buyer = a.buyer || {};
    return Object.assign({}, a, {
      buyerName: buyer.realName || '同学',
      buyerInitial: fmt.initial(buyer),
      buyerColor: buyer.color || '#188a5a',
      buyerClass: buyer.className || '',
      repText: fmt.repText(buyer),
      timeText: fmt.timeAgo(a.createdAt),
      amountText: fmt.money((Number(item.price) || 0) * (Number(a.qty) || 1)),
      statusText: a.status === 'pending' ? '待处理' : a.status === 'approved' ? '已同意' : '已拒绝',
      statusClass: a.status === 'pending' ? 'badge-warn' : a.status === 'approved' ? '' : 'badge-plain',
    });
  });
  const inquiries = (sale.inquiries || []).map((q) => {
    const buyer = q.buyer || {};
    return Object.assign({}, q, {
      buyerName: buyer.realName || '同学',
      buyerInitial: fmt.initial(buyer),
      buyerColor: buyer.color || '#188a5a',
      buyerClass: buyer.className || '',
      timeText: fmt.timeAgo(q.lastAt),
    });
  });
  const orders = (sale.orders || []).map((o) => {
    const buyer = o.buyer || {};
    return Object.assign({}, o, {
      buyerName: buyer.realName || '同学',
      buyerInitial: fmt.initial(buyer),
      buyerColor: buyer.color || '#188a5a',
      buyerClass: buyer.className || '',
      itemTitle: item.title || '商品',
      timeText: fmt.timeAgo(o.createdAt),
      amountText: fmt.money(o.total),
      statusText: o.status === 'completed' ? '已完成' : o.status === 'cancelled' ? '已取消' : '进行中',
      statusClass: o.status === 'completed' ? '' : o.status === 'cancelled' ? 'badge-plain' : 'badge-warn',
      canceled: o.status === 'cancelled',
      expireText: o.status === 'active' && o.expiresAt ? fmt.timeFull(o.expiresAt) : '',
    });
  });
  return Object.assign({}, sale, {
    item,
    applications,
    inquiries,
    inquiryCount: inquiries.length,
    orders,
    pendingCount: applications.filter((a) => a.status === 'pending').length,
  });
}

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    sales: [],
    filtered: [],
    filter: 'all',
    counts: { all: 0, pending: 0, active: 0, done: 0 },
    loading: true,
    error: '',
    decideOpen: false,
    decideApp: null,
    decideItem: null,
    decideAction: 'approve',
    rejectReason: '',
    submitting: false,
    delistOpen: false,
    delistItem: null,
    delistSubmitting: false,
    inquiriesOpen: false,
    inquirySale: null,
    pendingTotal: 0,
    rateOpen: false,
    rateOrder: null,
    score: 5,
    scoreText: RATE_WORDS[5],
    comment: '',
    rating: false,
    stars: [1, 2, 3, 4, 5],
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.user) this.loadSales();
  },

  onPullDownRefresh() {
    this.loadSales().then(() => wx.stopPullDownRefresh());
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  goPublish() {
    wx.switchTab({ url: '/pages/publish/publish' });
  },

  noop() {},

  async loadSales() {
    if (!this.data.loading) this.setData({ loading: true });
    try {
      const d = await api.get('/api/mine/sales');
      const sales = await image.localizeItems((d.sales || []).map(decorateSale), ['item.cover']);
      const pendingSales = sales.filter((s) => s.pendingCount > 0);
      const counts = {
        all: sales.length,
        pending: pendingSales.length,
        active: sales.filter((s) => s.item.status === 'active').length,
        done: sales.filter((s) => s.item.status !== 'active').length,
      };
      const pendingTotal = sales.reduce((n, s) => n + s.pendingCount, 0);
      this.setData({ sales, counts, pendingTotal, loading: false, error: '' }, () => this.applyFilter());
    } catch (e) {
      this.setData({ loading: false, error: e.message });
    }
  },

  setFilter(e) {
    const filter = e.currentTarget.dataset.filter;
    this.setData({ filter }, () => this.applyFilter());
  },

  applyFilter() {
    const { sales, filter } = this.data;
    let list = sales;
    if (filter === 'pending') list = sales.filter((s) => s.pendingCount > 0);
    else if (filter === 'active') list = sales.filter((s) => s.item.status === 'active');
    else if (filter === 'done') list = sales.filter((s) => s.item.status !== 'active');
    this.setData({ filtered: list });
  },

  goItem(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: '/pages/detail/detail?id=' + id });
  },

  /* ---------------- 审批 ---------------- */

  openDecide(e) {
    const id = e.currentTarget.dataset.id;
    const action = e.currentTarget.dataset.action;
    let found = null;
    this.data.sales.some((sale) => {
      const app = sale.applications.filter((a) => a.id === id)[0];
      if (app) {
        found = { app, sale };
        return true;
      }
      return false;
    });
    if (!found) return;
    this.setData(
      {
        decideOpen: true,
        decideApp: found.app,
        decideItem: found.sale.item,
        decideAction: action,
        rejectReason: '',
        submitting: false,
      },
      () => {
        const slide = this.selectComponent('#decideSlide');
        if (slide) slide.reset();
      }
    );
  },

  closeDecide() {
    if (this.data.submitting) return;
    this.setData({ decideOpen: false });
  },

  onReasonInput(e) {
    this.setData({ rejectReason: e.detail.value });
  },

  async confirmDecide() {
    if (this.data.submitting) return;
    const app = this.data.decideApp;
    const approve = this.data.decideAction === 'approve';
    this.setData({ submitting: true });
    try {
      await api.post('/api/applications/' + app.id + '/decide', {
        action: approve ? 'approve' : 'reject',
        reason: approve ? '' : (this.data.rejectReason || '').trim(),
      });
      getApp().globalData.feedDirty = true;
      this.setData({ decideOpen: false, submitting: false });
      wx.showToast({
        title: approve ? '已同意，库存已扣减 ' + app.qty + ' 件' : '已拒绝并通知买家',
        icon: 'none',
      });
      getApp().loadNotices().catch(() => {});
      this.loadSales();
    } catch (e) {
      this.setData({ submitting: false });
      const slide = this.selectComponent('#decideSlide');
      if (slide) slide.fail();
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  /* ---------------- 下架 ---------------- */

  openDelist(e) {
    const id = e.currentTarget.dataset.id;
    const sale = this.data.sales.filter((s) => s.item.id === id)[0];
    if (!sale) return;
    this.setData({ delistOpen: true, delistItem: sale.item, delistSubmitting: false }, () => {
      const slide = this.selectComponent('#delistSlide');
      if (slide) slide.reset();
    });
  },

  closeDelist() {
    if (this.data.delistSubmitting) return;
    this.setData({ delistOpen: false });
  },

  async confirmDelist() {
    if (this.data.delistSubmitting) return;
    const item = this.data.delistItem;
    this.setData({ delistSubmitting: true });
    try {
      await api.del('/api/items/' + item.id);
      getApp().globalData.feedDirty = true;
      this.setData({ delistOpen: false, delistSubmitting: false });
      wx.showToast({ title: '已下架', icon: 'none' });
      this.loadSales();
    } catch (e) {
      this.setData({ delistSubmitting: false });
      const slide = this.selectComponent('#delistSlide');
      if (slide) slide.fail();
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  openChat(e) {
    const orderId = e.currentTarget.dataset.order;
    if (orderId) wx.navigateTo({ url: '/pages/chat/chat?id=' + orderId });
  },

  /* ---------------- 编辑 / 咨询 ---------------- */

  editItem(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: '/pages/edit/edit?id=' + id });
  },

  openInquiries(e) {
    const id = e.currentTarget.dataset.id;
    const sale = this.data.sales.filter((s) => s.item.id === id)[0];
    if (!sale) return;
    this.setData({ inquiriesOpen: true, inquirySale: sale });
  },

  closeInquiries() {
    this.setData({ inquiriesOpen: false });
  },

  openInquiryChat(e) {
    const sale = this.data.inquirySale;
    const buyerId = e.currentTarget.dataset.buyer;
    if (!sale || !buyerId) return;
    this.setData({ inquiriesOpen: false });
    wx.navigateTo({ url: '/pages/chat/chat?item=' + sale.item.id + '&peer=' + buyerId });
  },

  /* ---------------- 订单 ---------------- */

  confirmOrder(e) {
    const id = e.currentTarget.dataset.order;
    wx.showModal({
      title: '确认面交完成',
      content: '确认已经当面完成交易？确认后订单结束，双方可以互相评价。',
      confirmText: '确认完成',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await api.post('/api/orders/' + id + '/confirm');
          getApp().loadNotices().catch(() => {});
          wx.showToast({ title: '订单已完成，可以评价了', icon: 'none' });
          this.loadSales();
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      },
    });
  },

  cancelOrder(e) {
    const id = e.currentTarget.dataset.order;
    wx.showModal({
      title: '取消这笔订单',
      content: '取消后库存会加回商品，确定要取消吗？',
      editable: true,
      placeholderText: '取消原因（选填）',
      confirmText: '取消订单',
      confirmColor: '#c94f3d',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await api.post('/api/orders/' + id + '/cancel', { reason: (res.content || '').trim() });
          getApp().globalData.feedDirty = true;
          getApp().loadNotices().catch(() => {});
          wx.showToast({ title: '订单已取消，库存已加回', icon: 'none' });
          this.loadSales();
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      },
    });
  },

  /* ---------------- 评价买家 ---------------- */

  openRateOrder(e) {
    const id = e.currentTarget.dataset.order;
    let found = null;
    this.data.sales.some((sale) => {
      const order = sale.orders.filter((o) => o.id === id)[0];
      if (order) {
        found = order;
        return true;
      }
      return false;
    });
    if (!found) return;
    this.setData({
      rateOpen: true,
      rateOrder: found,
      score: 5,
      scoreText: RATE_WORDS[5],
      comment: '',
      rating: false,
    });
  },

  closeRate() {
    if (this.data.rating) return;
    this.setData({ rateOpen: false });
  },

  pickStar(e) {
    const score = Number(e.currentTarget.dataset.score) || 5;
    this.setData({ score, scoreText: RATE_WORDS[score] });
  },

  onComment(e) {
    this.setData({ comment: e.detail.value });
  },

  async submitRate() {
    if (this.data.rating) return;
    const order = this.data.rateOrder;
    if (!order) return;
    this.setData({ rating: true });
    try {
      const r = await api.post('/api/orders/' + order.id + '/rate', {
        score: this.data.score,
        comment: (this.data.comment || '').trim(),
      });
      this.setData({ rateOpen: false, rating: false });
      wx.showToast({ title: '评分已提交，买家信誉 ' + Number(r.reputation).toFixed(1) + ' 分', icon: 'none' });
      this.loadSales();
    } catch (e) {
      this.setData({ rating: false });
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },
});
