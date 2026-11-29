Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    label: { type: String, value: '滑动确认' },
    busyLabel: { type: String, value: '处理中…' },
    doneLabel: { type: String, value: '已完成' },
    disabled: { type: Boolean, value: false },
    busy: { type: Boolean, value: false },
    tone: { type: String, value: 'primary' },
  },
  data: {
    left: 0,
    max: 0,
    dragging: false,
    done: false,
    padPx: 2,
    knobPx: 42,
    textLight: false,
    hint: '',
  },
  lifetimes: {
    attached() {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const unit = info.windowWidth / 750;
      const knobPx = 84 * unit;
      // 兜底宽度：真机上 selectorQuery 偶尔拿不到宽度时，保证仍然能拖动
      this.fallbackMax = Math.max(120, Math.round(info.windowWidth - 216 * unit));
      this.setData({ padPx: 4 * unit, knobPx });
    },
    ready() {
      this.measure();
      setTimeout(() => this.measure(), 320);
    },
  },
  pageLifetimes: {
    show() {
      this.measure();
    },
  },
  methods: {
    ensureMax() {
      if (this.data.max) return this.data.max;
      const fallback = this.fallbackMax || 200;
      this.setData({ max: fallback });
      return fallback;
    },
    measure() {
      const self = this;
      wx.createSelectorQuery()
        .in(this)
        .select('.sc-track')
        .boundingClientRect((rect) => {
          if (!rect || !rect.width) return;
          const max = Math.max(0, rect.width - self.data.knobPx - self.data.padPx * 2);
          if (max) self.setData({ max });
        })
        .exec();
    },
    fail() {
      this.setData({ left: 0, done: false, dragging: false, textLight: false });
    },
    reset() {
      this.fail();
    },
    onStart(e) {
      if (this.data.disabled || this.data.busy || this.data.done) return;
      this.ensureMax();
      this.startX = e.touches[0].clientX;
      this.startLeft = this.data.left;
      this._lastMove = 0;
      this.setData({ dragging: true });
    },
    onMove(e) {
      if (!this.data.dragging) return;
      const now = Date.now();
      if (now - (this._lastMove || 0) < 16) return;
      this._lastMove = now;
      const max = this.data.max || this.fallbackMax || 200;
      const dx = e.touches[0].clientX - this.startX;
      const left = Math.max(0, Math.min(max, this.startLeft + dx));
      const textLight = left > max * 0.44;
      const patch = { left };
      if (textLight !== this.data.textLight) patch.textLight = textLight;
      this.setData(patch);
    },
    onEnd(e) {
      if (!this.data.dragging) return;
      const max = this.data.max || this.fallbackMax || 200;
      let left = this.data.left;
      const t = e && e.changedTouches && e.changedTouches[0];
      if (t) left = Math.max(0, Math.min(max, this.startLeft + t.clientX - this.startX));
      if (max && left >= max * 0.82) {
        this.setData({ left: max, dragging: false, done: true, textLight: true });
        if (wx.vibrateShort) wx.vibrateShort({ type: 'light', fail() {} });
        this.triggerEvent('confirm');
      } else {
        this.setData({ left: 0, dragging: false, textLight: false });
      }
    },
  },
});
