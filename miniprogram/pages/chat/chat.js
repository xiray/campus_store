const api = require('../../utils/api');
const fmt = require('../../utils/format');
const config = require('../../utils/config');
const image = require('../../utils/image');
const recorder = require('../../utils/recorder');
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
      audioSrc: m.audio ? config.resolveImage(m.audio) : '',
      durationText: m.audio ? Math.max(1, Math.round(Number(m.duration) || 1)) + '″' : '',
      playing: false,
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
    voiceOn: false,
    voiceSeconds: 0,
    voiceCancel: false,
    playingId: '',
  },

  onLoad(options) {
    const itemId = (options && options.item) || '';
    this._recording = false;
    this._voiceCancelled = false;
    this.setData({
      id: (options && options.id) || '',
      itemId,
      peerId: (options && options.peer) || '',
      mode: itemId ? 'item' : 'order',
    });
    this.initRecorder();
    this.initAudio();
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
    this.cancelVoice();
  },

  onUnload() {
    this.stopPoll();
    this.cancelVoice();
    recorder.unbind();
    if (this._audio) {
      this._audio.destroy();
      this._audio = null;
    }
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
      const last = this.data.messages[this.data.messages.length - 1];
      const after = silent && this._loaded && last ? last.id : '';
      let url = isItem
        ? '/api/chat/item/' +
          this.data.itemId +
          (this.data.peerId ? '?peer=' + encodeURIComponent(this.data.peerId) : '')
        : '/api/chat/' + this.data.id;
      if (after) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'after=' + encodeURIComponent(after);
      const d = await api.get(url);

      // 轮询只取比最后一条更新的消息，追加而不是整段重拉
      if (after) {
        const fresh = decorateMessages(d.messages).filter(
          (msg) => !this.data.messages.some((old) => old.id === msg.id)
        );
        if (!fresh.length) return;
        const messages = this.data.messages.concat(fresh);
        this.setData({ messages, intoView: 'msg-' + fresh[fresh.length - 1].id });
        return;
      }

      const messages = decorateMessages(d.messages);
      this._loaded = true;
      const session = isItem ? decorateInquiry(d) : decorateOrder(d.order);
      if (isItem && !this.data.peerId && d.role === 'seller' && d.peer) {
        this.setData({ peerId: d.peer.id });
      }
      const lastOne = messages[messages.length - 1];
      this.setData({
        order: session,
        messages,
        loading: false,
        error: '',
        intoView: lastOne ? 'msg-' + lastOne.id : '',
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

  /* ---------------- 语音消息（长按录音，松开发送） ---------------- */

  initRecorder() {
    this._recorder = recorder.get();
    recorder.bind(
      (res) => this.handleRecordStop(res),
      (err) => this.handleRecordError(err)
    );
  },

  initAudio() {
    const audio = wx.createInnerAudioContext();
    audio.obeyMuteSwitch = false;
    audio.onEnded(() => this.clearPlaying());
    audio.onStop(() => this.clearPlaying());
    audio.onError(() => {
      // 有些环境不允许 InnerAudioContext 直接播 http:// 地址，
      // 和服务端/协议无关时，退一步下载成本地临时文件再播。
      const src = this._playingSrc;
      const id = this._playingId;
      if (!this._playingLocal && src && /^http:\/\//i.test(src) && id) {
        this._playingLocal = true;
        image
          .localize(src)
          .then((path) => {
            if (this._playingId !== id) return;
            if (!path || path === src) return this.failPlay();
            this._audio.src = path;
            this._audio.play();
          })
          .catch(() => this.failPlay());
        return;
      }
      this.failPlay();
    });
    this._audio = audio;
  },

  startVoice(e) {
    if (!this.data.user) return this.goAuth();
    const session = this.data.order;
    if (!session || session.canChat === false) return;
    if (this._recording) return;
    this._recording = true;
    this._voiceCancelled = false;
    const t = e && e.touches && e.touches[0];
    this._voiceStartY = t ? t.clientY : 0;
    this.setData({ voiceOn: true, voiceCancel: false, voiceSeconds: 0 });
    this._voiceStartedAt = Date.now();
    this.clearVoiceTimer();
    this._voiceTimer = setInterval(() => {
      const sec = Math.min(60, Math.floor((Date.now() - this._voiceStartedAt) / 1000));
      if (sec !== this.data.voiceSeconds) this.setData({ voiceSeconds: sec });
    }, 400);
    try {
      (this._recorder || recorder.get()).start({
        duration: 60000,
        sampleRate: 16000,
        numberOfChannels: 1,
        encodeBitRate: 48000,
        format: 'mp3',
      });
    } catch (err) {
      this.clearVoiceTimer();
      this._recording = false;
      this.setData({ voiceOn: false, voiceCancel: false, voiceSeconds: 0 });
      wx.showToast({ title: '录音启动失败，请检查麦克风权限', icon: 'none' });
    }
  },

  stopVoice(cancel) {
    if (!this._recording) return;
    this._recording = false;
    this._voiceCancelled = !!cancel;
    try {
      if (this._recorder) this._recorder.stop();
    } catch (e) {}
  },

  cancelVoice() {
    if (!this._recording) return;
    this._recording = false;
    this._voiceCancelled = true;
    this.clearVoiceTimer();
    this.setData({ voiceOn: false, voiceCancel: false, voiceSeconds: 0 });
    try {
      if (this._recorder) this._recorder.stop();
    } catch (e) {}
  },

  clearVoiceTimer() {
    if (this._voiceTimer) {
      clearInterval(this._voiceTimer);
      this._voiceTimer = null;
    }
  },

  handleRecordStop(res) {
    this.clearVoiceTimer();
    const cancelled = !!this._voiceCancelled;
    const durationMs = Number(res && res.duration) || 0;
    const tempPath = (res && res.tempFilePath) || '';
    this._recording = false;
    this._voiceCancelled = false;
    this.setData({ voiceOn: false, voiceCancel: false, voiceSeconds: 0 });
    if (cancelled) return;
    if (!tempPath || durationMs < 800) {
      wx.showToast({ title: '说话时间太短', icon: 'none' });
      return;
    }
    this.sendVoice(tempPath, Math.max(1, Math.min(60, Math.round(durationMs / 1000))));
  },

  handleRecordError(err) {
    this.clearVoiceTimer();
    this._recording = false;
    this._voiceCancelled = false;
    this.setData({ voiceOn: false, voiceCancel: false, voiceSeconds: 0 });
    const msg = String((err && err.errMsg) || '');
    const denied = /auth|permission|deny/i.test(msg);
    wx.showToast({ title: denied ? '需要麦克风权限，请在设置里打开' : '录音失败，请重试', icon: 'none' });
  },

  async sendVoice(filePath, seconds) {
    const session = this.data.order;
    if (!session) return;
    try {
      wx.showToast({ title: '发送语音…', icon: 'none', duration: 800 });
      const uploaded = await api.uploadFile('/api/upload/voice', filePath, 'file');
      if (!uploaded || !uploaded.url) throw new Error('语音上传失败，请重试');
      const payload = { audio: uploaded.url, duration: seconds };
      if (this.data.mode === 'item') {
        if (session.role === 'seller') payload.buyerId = this.data.peerId;
        await api.post('/api/chat/item/' + this.data.itemId, payload);
      } else {
        await api.post('/api/chat/' + this.data.id, payload);
      }
      await this.loadChat(true);
      getApp().loadNotices().catch(() => {});
    } catch (e) {
      wx.showToast({ title: e.message || '语音发送失败', icon: 'none' });
    }
  },

  playVoice(e) {
    const id = e.currentTarget.dataset.id;
    const src = e.currentTarget.dataset.src;
    if (!src) return;
    if (this._playingId === id) {
      if (this._audio) this._audio.stop();
      return;
    }
    if (!this._audio) this.initAudio();
    this._playingSrc = src;
    this._playingLocal = false;
    // 直接换 src 会停掉上一条，避免 stop() 的异步回调把新的播放状态清掉
    this._audio.src = src;
    this._audio.play();
    this._playingId = id;
    this.setData({
      playingId: id,
      messages: this.data.messages.map((m) => Object.assign({}, m, { playing: m.id === id })),
    });
  },

  failPlay() {
    this.clearPlaying();
    wx.showToast({ title: '语音播放失败，检查网络或服务端是否在运行', icon: 'none' });
  },

  clearPlaying() {
    this._playingId = '';
    this._playingSrc = '';
    this._playingLocal = false;
    if (!this.data.playingId) return;
    this.setData({
      playingId: '',
      messages: this.data.messages.map((m) => (m.playing ? Object.assign({}, m, { playing: false }) : m)),
    });
  },

  onVoiceStart(e) {
    this.startVoice(e);
  },

  onVoiceMove(e) {
    if (!this._recording) return;
    const t = e.touches && e.touches[0];
    if (!t || !this._voiceStartY) return;
    const cancel = this._voiceStartY - t.clientY > 60;
    if (cancel !== this.data.voiceCancel) this.setData({ voiceCancel: cancel });
  },

  onVoiceEnd() {
    if (!this._recording) return;
    this.stopVoice(this.data.voiceCancel);
  },

  onVoiceCancel() {
    this.stopVoice(true);
  },

  onInputLongPress(e) {
    // 输入框有文字时长按是选择文本，不抢这个手势
    if (this.data.input) return;
    this.startVoice(e);
  },

  onInputVoiceEnd() {
    if (this._recording) this.stopVoice(this.data.voiceCancel);
  },

  onInputVoiceMove(e) {
    if (this._recording) this.onVoiceMove(e);
  },

  noop() {},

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
