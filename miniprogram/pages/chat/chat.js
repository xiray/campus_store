const api = require('../../utils/api');
const fmt = require('../../utils/format');
const themeUtil = require('../../utils/theme');

function decorateOrder(o) {
  if (!o) return null;
  const other = o.other || {};
  return Object.assign({}, o, {
    mode: 'order',
    otherId: other.id,
    otherName: other.realName || '同学',
    otherInitial: fmt.initial(other),
    otherColor: other.color || '#188a5a',
    itemTitle: (o.item && o.item.title) || '交易',
    roleText: o.role === 'buyer' ? '卖家' : '买家',
    amountText: '￥' + fmt.money(o.total),
    canChat: true,
  });
}

function decorateInquiry(d) {
  const item = fmt.decorateItem(d.item) || {};
  const peer = d.peer || {};
  return {
    mode: 'item',
    item,
    itemTitle: item.title || '商品',
    otherId: peer.id,
    otherName: peer.realName || '同学',
    otherInitial: fmt.initial(peer),
    otherColor: peer.color || '#188a5a',
    role: d.role,
    roleText: d.role === 'seller' ? '买家' : '卖家',
    amountText: item.priceText ? '￥' + item.priceText : '',
    canChat: d.canChat !== false,
    statusText: item.status === 'active' ? '在售' : item.statusText || '已结束',
  };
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
    mode: 'order',
    itemId: '',
    peerId: '',
    order: null,
    messages: [],
    loading: true,
    error: '',
    input: '',
    intoView: '',
    sending: false,
  },

  onLoad(options) {
    const itemId = (options && options.item) || '';
    this.setData({
      id: (options && options.id) || '',
      itemId,
      peerId: (options && options.peer) || '',
      mode: itemId ? 'item' : 'order',
    });
  },

  onShow() {
    themeUtil.useTheme(this);
    const app = getApp();
    this.setData({ user: app.globalData.user });
    if (app.globalData.user && (this.data.id || this.data.itemId)) {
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
      const isItem = this.data.mode === 'item';
      const url = isItem
        ? '/api/chat/item/' +
          this.data.itemId +
          (this.data.peerId ? '?peer=' + encodeURIComponent(this.data.peerId) : '')
        : '/api/chat/' + this.data.id;
      const d = await api.get(url);
      const messages = decorateMessages(d.messages);
      if (silent && messages.length === this.data.messages.length && this.data.order) return;
      const session = isItem ? decorateInquiry(d) : decorateOrder(d.order);
      if (isItem && !this.data.peerId && d.role === 'seller' && d.peer) {
        this.setData({ peerId: d.peer.id });
      }
      const last = messages[messages.length - 1];
      this.setData({
        order: session,
        messages,
        loading: false,
        error: '',
        intoView: last ? 'msg-' + last.id : '',
      });
      if (session && session.otherName) {
        wx.setNavigationBarTitle({ title: '与 ' + session.otherName + ' 私信' });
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
    const session = this.data.order;
    if (session && session.canChat === false) {
      return wx.showToast({ title: '这件闲置已经结束，无法继续发送', icon: 'none' });
    }
    this.setData({ sending: true });
    try {
      if (this.data.mode === 'item') {
        const payload = { text };
        if (session && session.role === 'seller') payload.buyerId = this.data.peerId;
        await api.post('/api/chat/item/' + this.data.itemId, payload);
      } else {
        await api.post('/api/chat/' + this.data.id, { text });
      }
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

  goUser() {
    const id = this.data.order && this.data.order.otherId;
    if (id) wx.navigateTo({ url: '/pages/user/user?id=' + id });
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
