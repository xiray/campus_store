/* 成色滑杆：view + touch 自绘，避免内置 <slider> 在开发者工具首帧 / 页面动画下拖不动 */

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function pctOf(value, min, max) {
  if (!(max > min)) return 0;
  return clamp(((Number(value) - min) / (max - min)) * 100, 0, 100);
}

function valueOfPct(pct, min, max, step) {
  const raw = min + (clamp(pct, 0, 100) / 100) * (max - min);
  const s = step > 0 ? step : 1;
  const snapped = Math.round((raw - min) / s) * s + min;
  return Math.round(clamp(snapped, min, max) * 1000) / 1000;
}

Component({
  properties: {
    value: { type: Number, value: 8 },
    min: { type: Number, value: 5 },
    max: { type: Number, value: 10 },
    step: { type: Number, value: 1 },
    activeColor: { type: String, value: '#188a5a' },
    trackColor: { type: String, value: '#e4ded2' },
    blockColor: { type: String, value: '#ffffff' },
    disabled: { type: Boolean, value: false },
  },

  data: {
    pct: 0,
    dragging: false,
  },

  observers: {
    'value, min, max': function (value, min, max) {
      // 拖动过程中由组件自己算位置，避免页面回写 value 造成抖动
      if (this._dragging) return;
      this.setData({ pct: pctOf(value, min, max) });
    },
  },

  lifetimes: {
    attached() {
      const { value, min, max } = this.data;
      this.setData({ pct: pctOf(value, min, max) });
    },
    ready() {
      this.measure();
      // 图片/字体加载后宽度可能变，再量一次
      setTimeout(() => this.measure(), 320);
    },
  },

  methods: {
    measure() {
      wx.createSelectorQuery()
        .in(this)
        .select('.rb')
        .boundingClientRect((rect) => {
          if (rect && rect.width) this._rect = rect;
        })
        .exec();
    },

    emit(value) {
      const pct = pctOf(value, this.data.min, this.data.max);
      if (value === this._last) {
        if (pct !== this.data.pct) this.setData({ pct });
        return;
      }
      this._last = value;
      this.setData({ pct });
      this.triggerEvent('change', { value });
    },

    onStart(e) {
      if (this.data.disabled) return;
      const touch = e.touches && e.touches[0];
      if (!touch) return;

      this._dragging = true;
      this._startX = touch.clientX;

      // 点到哪就跳到哪；点在滑块上时基本不跳
      const rect = this._rect;
      this._startPct = rect && rect.width
        ? clamp(((touch.clientX - rect.left) / rect.width) * 100, 0, 100)
        : this.data.pct;

      this._last = null;
      this.setData({ dragging: true });
      this.emit(valueOfPct(this._startPct, this.data.min, this.data.max, this.data.step));

      // 每次按下都重新量宽度，布局变化后也不会拖偏
      this.measure();
    },

    onMove(e) {
      if (!this._dragging) return;
      const touch = e.touches && e.touches[0];
      if (!touch) return;
      const rect = this._rect;
      if (!rect || !rect.width) return;

      const pct = clamp(this._startPct + ((touch.clientX - this._startX) / rect.width) * 100, 0, 100);
      this.emit(valueOfPct(pct, this.data.min, this.data.max, this.data.step));
    },

    onEnd() {
      if (!this._dragging) return;
      this._dragging = false;
      this.setData({ dragging: false });
      this.measure();
    },
  },
});
