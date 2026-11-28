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
      const info = wx.getSystemInfoSync();
      const unit = info.windowWidth / 750;
      this.setData({ padPx: 4 * unit, knobPx: 84 * unit });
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
    measure() {
      const self = this;
      wx.createSelectorQuery()
        .in(this)
        .select('.sc-track')
        .boundingClientRect((rect) => {
          if (!rect) return;
          const max = Math.max(0, rect.width - self.data.knobPx - self.data.padPx * 2);
          self.setData({ max });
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
      if (!this.data.max) this.measure();
      this.startX = e.touches[0].clientX;
      this.startLeft = this.data.left;
      this.setData({ dragging: true });
    },
    onMove(e) {
      if (!this.data.dragging) return;
      const dx = e.touches[0].clientX - this.startX;
      const left = Math.max(0, Math.min(this.data.max, this.startLeft + dx));
      this.setData({ left, textLight: left > this.data.max * 0.44 });
    },
    onEnd() {
      if (!this.data.dragging) return;
      const { left, max } = this.data;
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
