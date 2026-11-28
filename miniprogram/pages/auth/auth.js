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
    // 登录
    username: '',
    password: '',
    remember: true,
    // 注册
    realName: '',
    className: '',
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

  async submit() {
    if (this.data.submitting) return;
    const isReg = this.data.mode === 'register';
    const username = (isReg ? this.data.regUsername : this.data.username).trim();
    const password = isReg ? this.data.regPassword : this.data.password;
    if (!username) return this.setError('请填写用户名');
    if (!password) return this.setError('请填写密码');
    if (isReg) {
      if ((this.data.realName || '').trim().length < 2) return this.setError('请填写真实姓名（至少 2 个字）');
      if (!(this.data.className || '').trim()) return this.setError('请填写班级');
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
            password,
            password2: this.data.regPassword2,
          }
        : { username, password, remember: this.data.remember };
      const d = isReg ? await api.post('/api/register', payload) : await api.post('/api/login', payload);
      if (!d.sessionToken) {
        throw new Error('登录成功但没有拿到小程序会话，请重启校园集市服务端后再试');
      }
      api.setToken(d.sessionToken);
      const app = getApp();
      app.setSession(d.sessionToken, d.user);
      wx.showToast({ title: isReg ? '注册成功' : '欢迎回来，' + d.user.realName, icon: 'none' });
      setTimeout(() => {
        const pages = getCurrentPages();
        if (pages.length > 1) wx.navigateBack();
        else wx.switchTab({ url: '/pages/index/index' });
      }, 450);
    } catch (e) {
      this.setError(e.message || '操作失败');
      this.setData({ submitting: false });
    }
  },

  setError(msg) {
    this.setData({ error: msg, submitting: false });
  },

  editBaseUrl() {
    const self = this;
    wx.showModal({
      title: '服务端地址',
      editable: true,
      content: config.getBaseUrl(),
      placeholderText: 'http://192.168.1.5:3000',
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
