const TABS = [
  { path: '/pages/index/index', label: '集市', icon: '▦' },
  { path: '/pages/publish/publish', label: '发布', icon: '＋' },
  { path: '/pages/me/me', label: '我的', icon: '◔' },
];

Component({
  data: {
    selected: 0,
    sliderPos: 0,
    dark: false,
    badge: 0,
    tabs: TABS,
    sliderClass: '',
  },
  lifetimes: {
    attached() {
      this.syncFromPage('attached');
    },
  },
  pageLifetimes: {
    show() {
      this.syncFromPage('show');
    },
    hide() {
      clearTimeout(this._sliderTimer);
      this._animatingTo = null;
      if (this.data.sliderClass || this.data.sliderPos !== this.data.selected) {
        this.setData({ sliderClass: '', sliderPos: this.data.selected });
      }
    },
  },
  methods: {
    syncFromPage(mode) {
      const app = getApp();
      const pages = getCurrentPages();
      const page = pages[pages.length - 1];
      const route = page ? '/' + page.route : '';
      const index = TABS.findIndex((t) => t.path === route);
      const base = {
        dark: app.globalData.theme === 'dark',
        badge: app.globalData.unread || 0,
      };

      const anim = app.globalData.tabAnim;
      if (index >= 0 && anim && anim.to === index && anim.from !== index) {
        if (mode === 'attached') {
          // 先摆到起点，等页面 show 之后再启动动画，避免动画在页面显示前跑完
          this.setData(Object.assign({ selected: index, sliderPos: anim.from }, base));
          return;
        }
        app.globalData.tabAnim = null;
        clearTimeout(this._sliderTimer);
        this._animatingTo = index;
        this.setData(Object.assign({ selected: index, sliderPos: anim.from }, base));
        this._sliderTimer = setTimeout(() => {
          this.setData({ sliderClass: 'slide-' + anim.from + '-' + anim.to });
        }, 20);
        return;
      }

      if (this._animatingTo != null) {
        // 动画进行中，只同步主题/未读，不要改滑块位置
        const patch = {};
        if (this.data.dark !== base.dark) patch.dark = base.dark;
        if (this.data.badge !== base.badge) patch.badge = base.badge;
        if (Object.keys(patch).length) this.setData(patch);
        return;
      }

      const patch = {};
      if (this.data.dark !== base.dark) patch.dark = base.dark;
      if (this.data.badge !== base.badge) patch.badge = base.badge;
      const target = index >= 0 ? index : this.data.selected;
      if (this.data.selected !== target) patch.selected = target;
      if (this.data.sliderPos !== target) patch.sliderPos = target;
      if (Object.keys(patch).length) this.setData(patch);
    },
    onSliderEnd(e) {
      const cls = this.data.sliderClass;
      if (!cls) return;
      const name = e && e.detail && e.detail.animationName;
      if (name && name !== 'sc-' + cls) return;
      this._animatingTo = null;
      this.setData({ sliderClass: '', sliderPos: this.data.selected });
    },
    switchTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      const pages = getCurrentPages();
      const page = pages[pages.length - 1];
      const current = page ? TABS.findIndex((t) => t.path === '/' + page.route) : -1;
      if (index === current) return;
      getApp().globalData.tabAnim = {
        from: current >= 0 ? current : this.data.selected,
        to: index,
      };
      getApp().globalData.tabSwitchAt = Date.now();
      wx.switchTab({
        url: TABS[index].path,
        fail: () => {
          getApp().globalData.tabAnim = null;
        },
      });
    },
  },
});
