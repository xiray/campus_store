const api = require('../../utils/api');
const config = require('../../utils/config');
const themeUtil = require('../../utils/theme');

Page({
  data: {
    theme: 'light',
    isDark: false,
    mode: 'login',
    next: '',
    baseUrl: '',
    error: '',
    submitting: false,
    wechatReady: true,
    wechatBusy: false,
    bindToken: '',
    // 登录
    username: '',
    password: '',
    remember: true,
    // 注册
    realName: '',
    className: '',
    campusCode: '',
    campusPassword: '',
    regUsername: '',
    regPassword: '',
    regPassword2: '',
  },

  onLoad(options) {
    this.setData({
      mode: (options && options.mode) === 'register' ? 'register' : 'login',
      next: (options && options.next) || '',
      baseUrl: config.getBaseUrl(),
    });
    this.loadWechatStatus();
  },

  async loadWechatStatus() {
    try {
      const d = await api.get('/api/wechat/status');
      this.setData({ wechatReady: !!d.configured });
    } catch (e) {
      // 旧服务端没有这个接口时，隐藏微信入口，不影响账号密码登录
      this.setData({ wechatReady: false });
    }
  },

  onShow() {
    themeUtil.useTheme(this);
  },

  switchMode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ mode, error: '' });
  },

  onField(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value, error: '' });
  },

  onRemember(e) {
    this.setData({ remember: !!e.detail.value });
  },

  fillDemo() {
    this.setData({ mode: 'login', username: 'linxm', password: '123456', error: '' });
  },

  /* ---------------- 微信登录 ---------------- */

  wechatLogin() {
    if (this.data.wechatBusy || this.data.submitting) return;
    if (!this.data.wechatReady) return this.setError('服务端还没有配置微信登录');
    this.setData({ wechatBusy: true, error: '' });
    wx.login({
      success: async (res) => {
        if (!res.code) {
          this.setData({ wechatBusy: false });
          return this.setError('微信没有返回登录 code');
        }
        try {
          const d = await api.post('/api/wechat/login', {
            code: res.code,
            remember: this.data.remember,
          });
          if (d.needBind) {
            this.setData({ bindToken: d.bindToken || '', mode: 'login', wechatBusy: false });
            wx.showToast({ title: '请先绑定一个拾集账号', icon: 'none' });
            return;
          }
          if (!d.sessionToken) {
            throw new Error('微信登录成功但没有拿到小程序会话，请重启校园集市服务端后再试');
          }
          api.setToken(d.sessionToken);
          getApp().setSession(d.sessionToken, d.user);
          this.setData({ wechatBusy: false });
          this.finishLogin('微信登录成功');
        } catch (e) {
          this.setData({ wechatBusy: false });
          this.setError(e.message || '微信登录失败');
        }
      },
      fail: () => {
        this.setData({ wechatBusy: false });
        this.setError('微信登录被取消或失败');
      },
    });
  },

  cancelBind() {
    this.setData({ bindToken: '', error: '' });
  },

  finishLogin(title) {
    wx.showToast({ title, icon: 'none' });
    setTimeout(() => {
      const pages = getCurrentPages();
      if (pages.length > 1) wx.navigateBack();
      else wx.switchTab({ url: '/pages/index/index' });
    }, 450);
  },

  async submit() {
    if (this.data.submitting || this.data.wechatBusy) return;
    const isReg = this.data.mode === 'register';
    const binding = !!this.data.bindToken;
    const username = (isReg ? this.data.regUsername : this.data.username).trim();
    const password = isReg ? this.data.regPassword : this.data.password;
    if (!username) return this.setError('请填写用户名');
    if (!password) return this.setError('请填写密码');
    if (isReg) {
      if ((this.data.realName || '').trim().length < 2) return this.setError('请填写真实姓名（至少 2 个字）');
      if (!(this.data.className || '').trim()) return this.setError('请填写班级');
      if (!/^\d{4}$/.test(String(this.data.campusCode || '').trim())) return this.setError('请输入 4 位数字校区码');
      if (!/^\d{4}$/.test(String(this.data.campusPassword || '').trim())) return this.setError('请输入 4 位数字校区密码');
      if (password.length < 6) return this.setError('密码至少 6 位');
      if (password !== this.data.regPassword2) return this.setError('两次输入的密码不一致');
    }

    this.setData({ submitting: true, error: '' });
    try {
      const payload = isReg
        ? {
            realName: this.data.realName.trim(),
            username,
            className: this.data.className.trim(),
            campusCode: String(this.data.campusCode).trim(),
            campusPassword: String(this.data.campusPassword).trim(),
            password,
            password2: this.data.regPassword2,
          }
        : { username, password, remember: this.data.remember };
      if (binding) {
        payload.bindToken = this.data.bindToken;
        payload.mode = isReg ? 'register' : 'login';
        payload.remember = this.data.remember;
      }
      const d = binding
        ? await api.post('/api/wechat/bind', payload)
        : isReg
        ? await api.post('/api/register', payload)
        : await api.post('/api/login', payload);
      if (!d.sessionToken) {
        throw new Error('登录成功但没有拿到小程序会话，请重启校园集市服务端后再试');
      }
      api.setToken(d.sessionToken);
      getApp().setSession(d.sessionToken, d.user);
      const title = binding
        ? isReg
          ? '注册并绑定成功'
          : '绑定成功，已登录'
        : isReg
        ? '注册成功'
        : '欢迎回来，' + d.user.realName;
      this.setData({ submitting: false });
      this.finishLogin(title);
    } catch (e) {
      this.setError(e.message || '操作失败');
      this.setData({ submitting: false });
    }
  },

  setError(msg) {
    this.setData({ error: msg, submitting: false, wechatBusy: false });
  },

  editBaseUrl() {
    const self = this;
    wx.showModal({
      title: '服务端地址',
      editable: true,
      content: config.getBaseUrl(),
      placeholderText: config.DEFAULT_BASE_URL,
      success(res) {
        if (!res.confirm || !res.content) return;
        try {
          const url = config.setBaseUrl(res.content);
          self.setData({ baseUrl: url, error: '' });
          wx.showToast({ title: '地址已更新', icon: 'none' });
        } catch (e) {
          wx.showToast({ title: e.message, icon: 'none' });
        }
      },
    });
  },

  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.switchTab({ url: '/pages/index/index' });
  },
});
