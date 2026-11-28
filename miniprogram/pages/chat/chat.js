const api = require('../../utils/api');
const fmt = require('../../utils/format');
const themeUtil = require('../../utils/theme');

function decorateOrder(o) {
  if (!o) return null;
  const other = o.other || {};
  return Object.assign({}, o, {
    otherName: other.realName || '同学',
    otherInitial: fmt.initial(other),
    otherColor: other.color || '#188a5a',
    itemTitle: (o.item && o.item.title) || '交易',
    roleText: o.role === 'buyer' ? '卖家' : '买家',
  });
}

function decorateMessages(list) {
  return (list || []).map((m) =>
    Object.assign({}, m, {
      timeText: fmt.clock(m.at),
      fromInitial: fmt.initial(m.from),
      fromColor: (m.from && m.from.color) || '#188a5a',
    })
  );
}

Page({
  data: {
    theme: 'light',
    isDark: false,
    user: null,
    id: '',
    order: null,
    messages: [],
    loading: true,
    error: '',
    input: '',
    intoView: '',
    sending: false,
  },

  onLoad(options) {
    this.setData({ id: (options && options.id) || '' });
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.user && this.data.id) {
      this.loadChat();
      this.startPoll();
    }
  },

  onHide() {
    this.stopPoll();
  },

  onUnload() {
    this.stopPoll();
  },

  startPoll() {
    this.stopPoll();
    this.timer = setInterval(() => this.loadChat(true), 5000);
  },

  stopPoll() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  },

  async loadChat(silent) {
    if (!silent) this.setData({ loading: true });
    try {
      const d = await api.get('/api/chat/' + this.data.id);
      const messages = decorateMessages(d.messages);
      if (silent && messages.length === this.data.messages.length && this.data.order) return;
      const last = messages[messages.length - 1];
      this.setData({
        order: decorateOrder(d.order),
        messages,
        loading: false,
        error: '',
        intoView: last ? 'msg-' + last.id : '',
      });
      if (d.order && d.order.other) {
        wx.setNavigationBarTitle({ title: '与 ' + (d.order.other.realName || '同学') + ' 私信' });
      }
    } catch (e) {
      if (!silent) this.setData({ loading: false, error: e.message });
    }
  },

  onInput(e) {
    this.setData({ input: e.detail.value });
  },

  async send() {
    const text = (this.data.input || '').trim();
    if (!text || this.data.sending) return;
    this.setData({ sending: true });
    try {
      await api.post('/api/chat/' + this.data.id, { text });
      this.setData({ input: '' });
      await this.loadChat(true);
      getApp().loadNotices().catch(() => {});
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    } finally {
      this.setData({ sending: false });
    }
  },

  goItem() {
    const item = this.data.order && this.data.order.item;
    if (item && item.id) wx.navigateTo({ url: '/pages/detail/detail?id=' + item.id });
  },

  goAuth() {
    wx.navigateTo({ url: '/pages/auth/auth' });
  },

  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.switchTab({ url: '/pages/index/index' });
  },
});
