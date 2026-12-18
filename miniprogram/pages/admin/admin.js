const api = require('../../utils/api');
const fmt = require('../../utils/format');
const themeUtil = require('../../utils/theme');

function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

Page({
  data: {
    theme: 'light',
    isDark: false,
    ready: false,
    authed: false,
    passwordInput: '',
    loggingIn: false,
    loading: false,
    error: '',
    stats: { users: 0, items: 0, pending: 0, orders: 0, online: 0 },
    users: [],
    allCount: 0,
    keyword: '',
    showAll: false,
    ai: { configured: false, apiKeyMasked: '', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
    aiKey: '',
    aiBaseUrl: 'https://api.deepseek.com',
    aiModel: 'deepseek-chat',
    aiSaving: false,
    campusCode: '',
    campusPassword: '',
    campusSaving: false,
  },

  onLoad() {
    this._allUsers = [];
    this._revealed = [];
    this._booted = false;
  },

  onShow() {
    themeUtil.useTheme(this);
    if (this._booted) return;
    this._booted = true;
    if (api.getAdminToken()) {
      this.loadAll();
    } else {
      this.setData({ ready: true });
    }
  },

  onPullDownRefresh() {
    if (!this.data.authed) return wx.stopPullDownRefresh();
    this.loadAll().then(() => wx.stopPullDownRefresh());
  },

  /* ---------------- 登录态 ---------------- */

  onPasswordInput(e) {
    this.setData({ passwordInput: e.detail.value });
  },

  async login() {
    const password = String(this.data.passwordInput || '').trim();
    if (!password) return wx.showToast({ title: '请输入管理员口令', icon: 'none' });
    if (this.data.loggingIn) return;
    this.setData({ loggingIn: true });
    try {
      const d = await api.request('/api/monitor/login', {
        method: 'POST',
        admin: true,
        data: { password },
      });
      if (d.monitorToken) api.setAdminToken(d.monitorToken);
      this.setData({ authed: true, passwordInput: '', error: '' });
      await this.loadAll();
    } catch (e) {
      wx.showToast({ title: e.message || '口令不对', icon: 'none' });
    } finally {
      this.setData({ loggingIn: false });
    }
  },

  logout() {
    wx.showModal({
      title: '退出后台',
      content: '退出后需要重新输入管理员口令。',
      success: (res) => {
        if (!res.confirm) return;
        api.request('/api/monitor/logout', { method: 'POST', admin: true }).catch(() => {});
        api.clearAdminToken();
        this._allUsers = [];
        this._revealed = [];
        this.setData({ authed: false, users: [], stats: { users: 0, items: 0, pending: 0, orders: 0, online: 0 } });
      },
    });
  },

  /* ---------------- 数据 ---------------- */

  async loadAll() {
    this.setData({ loading: true, error: '' });
    try {
      const [u, o, st] = await Promise.all([
        api.request('/api/monitor/users', { admin: true }),
        api.request('/api/monitor/overview', { admin: true }),
        api.request('/api/monitor/settings', { admin: true }),
      ]);
      this._allUsers = u.users || [];
      const s = o.stats || {};
      this.setData({
        ready: true,
        authed: true,
        loading: false,
        allCount: this._allUsers.length,
        stats: {
          users: s.users || 0,
          items: s.items || 0,
          pending: s.pending || 0,
          orders: s.orders || 0,
          online: s.online || 0,
        },
      });
      this.applySettings(st.settings || st);
      this.refreshView();
    } catch (e) {
      if (e.status === 401) {
        this.setData({ ready: true, authed: false, loading: false, users: [], error: '' });
      } else {
        this.setData({ ready: true, loading: false, error: e.message || '加载失败' });
      }
    }
  },

  refreshView() {
    const q = String(this.data.keyword || '').trim().toLowerCase();
    const list = (this._allUsers || [])
      .filter((u) => {
        if (!q) return true;
        return (
          String(u.username || '').toLowerCase().indexOf(q) >= 0 ||
          String(u.realName || '').toLowerCase().indexOf(q) >= 0 ||
          String(u.className || '').toLowerCase().indexOf(q) >= 0
        );
      })
      .map((u) => {
        const show = this.data.showAll || this._revealed.indexOf(u.id) >= 0;
        return Object.assign({}, u, {
          initial: fmt.initial(u),
          show,
          pwText: !u.hasPassword ? '未记录（用户登录后自动补上）' : show ? u.password : '••••••',
          createdText: fmt.timeFull(u.createdAt) || '—',
          lastLoginText: u.lastLogin ? fmt.timeFull(u.lastLogin) : '从未登录',
        });
      });
    this.setData({ users: list });
  },

  onKeyword(e) {
    this.setData({ keyword: e.detail.value });
    this.refreshView();
  },

  toggleAll() {
    this.setData({ showAll: !this.data.showAll }, () => this.refreshView());
  },

  retry() {
    this.loadAll();
  },

  /* ---------------- 密码操作 ---------------- */

  togglePw(e) {
    const id = e.currentTarget.dataset.id;
    const idx = this._revealed.indexOf(id);
    if (idx >= 0) this._revealed.splice(idx, 1);
    else this._revealed.push(id);
    this.refreshView();
  },

  copyPw(e) {
    const user = this._findUser(e.currentTarget.dataset.id);
    if (!user) return;
    if (!user.hasPassword) return wx.showToast({ title: '这个账号还没有记录密码', icon: 'none' });
    wx.setClipboardData({
      data: user.password,
      success: () => wx.showToast({ title: '密码已复制', icon: 'none' }),
      fail: () => wx.showToast({ title: '复制失败', icon: 'none' }),
    });
  },

  resetPw(e) {
    const user = this._findUser(e.currentTarget.dataset.id);
    if (!user) return;
    wx.showModal({
      title: '重置密码',
      content: randomPassword(),
      editable: true,
      placeholderText: '新密码，至少 6 位',
      confirmText: '确认重置',
      confirmColor: '#c94f3d',
      success: async (res) => {
        if (!res.confirm) return;
        const password = String(res.content || '').trim();
        if (password.length < 6) return wx.showToast({ title: '密码至少 6 位', icon: 'none' });
        wx.showLoading({ title: '重置中…', mask: true });
        try {
          const d = await api.request('/api/monitor/users/' + encodeURIComponent(user.id) + '/password', {
            method: 'POST',
            admin: true,
            data: { password },
          });
          user.password = d.password || password;
          user.hasPassword = true;
          if (this._revealed.indexOf(user.id) < 0) this._revealed.push(user.id);
          this.refreshView();
          wx.hideLoading();
          wx.showModal({
            title: '密码已重置',
            content:
              (user.realName || user.username) +
              ' 的新密码：' +
              user.password +
              '\n该账号已登录的会话已失效。',
            showCancel: false,
          });
        } catch (err) {
          wx.hideLoading();
          if (err.status === 401) {
            this.setData({ authed: false });
          } else {
            wx.showToast({ title: err.message || '重置失败', icon: 'none' });
          }
        }
      },
    });
  },

  /* ---------------- AI 配置 ---------------- */

  applySettings(settings) {
    const s = settings || {};
    const ai = {
      configured: !!s.configured,
      apiKeyMasked: s.apiKeyMasked || '',
      baseUrl: s.baseUrl || 'https://api.deepseek.com',
      model: s.model || 'deepseek-chat',
    };
    this.setData({ ai, aiKey: '', aiBaseUrl: ai.baseUrl, aiModel: ai.model });
    this.setData({
      campusCode: s.campusCode || '',
      campusPassword: s.campusPassword || '',
    });
  },

  onAiKey(e) {
    this.setData({ aiKey: e.detail.value });
  },

  onAiBaseUrl(e) {
    this.setData({ aiBaseUrl: e.detail.value });
  },

  onAiModel(e) {
    this.setData({ aiModel: e.detail.value });
  },

  async saveAi() {
    if (this.data.aiSaving) return;
    const baseUrl = String(this.data.aiBaseUrl || '').trim().replace(/\/+$/, '');
    const model = String(this.data.aiModel || '').trim();
    if (!/^https?:\/\/[^\s/]+/i.test(baseUrl)) {
      return wx.showToast({ title: 'Base URL 需要以 http:// 或 https:// 开头', icon: 'none' });
    }
    if (!model) return wx.showToast({ title: '请填写模型名称', icon: 'none' });
    const payload = { baseUrl, model };
    const key = String(this.data.aiKey || '').trim();
    if (key) payload.apiKey = key;
    this.setData({ aiSaving: true });
    try {
      const d = await api.request('/api/monitor/settings', { method: 'POST', admin: true, data: payload });
      this.applySettings(d.settings || d);
      wx.showToast({ title: 'AI 配置已保存', icon: 'none' });
    } catch (e) {
      if (e.status === 401) this.setData({ authed: false });
      else wx.showToast({ title: e.message || '保存失败', icon: 'none' });
    } finally {
      this.setData({ aiSaving: false });
    }
  },

  clearAiKey() {
    wx.showModal({
      title: '清除 API Key',
      content: '清除后 AI 会回退到本地模板，确定吗？',
      confirmColor: '#c94f3d',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          const d = await api.request('/api/monitor/settings', {
            method: 'POST',
            admin: true,
            data: { clearKey: true },
          });
          this.applySettings(d.settings || d);
          wx.showToast({ title: 'API Key 已清除', icon: 'none' });
        } catch (e) {
          if (e.status === 401) this.setData({ authed: false });
          else wx.showToast({ title: e.message || '清除失败', icon: 'none' });
        }
      },
    });
  },

  /* ---------------- 校区核验配置 ---------------- */

  onCampusCode(e) {
    this.setData({ campusCode: e.detail.value });
  },

  onCampusPassword(e) {
    this.setData({ campusPassword: e.detail.value });
  },

  async saveCampus() {
    if (this.data.campusSaving) return;
    const campusCode = String(this.data.campusCode || '').trim();
    const campusPassword = String(this.data.campusPassword || '').trim();
    if (!/^\d{4}$/.test(campusCode)) return wx.showToast({ title: '校区码需要是 4 位数字', icon: 'none' });
    if (!/^\d{4}$/.test(campusPassword)) return wx.showToast({ title: '校区密码需要是 4 位数字', icon: 'none' });
    this.setData({ campusSaving: true });
    try {
      const d = await api.request('/api/monitor/settings', {
        method: 'POST',
        admin: true,
        data: { campusCode, campusPassword },
      });
      this.applySettings(d.settings || d);
      wx.showToast({ title: '校区码配置已保存', icon: 'none' });
    } catch (e) {
      if (e.status === 401) this.setData({ authed: false });
      else wx.showToast({ title: e.message || '保存失败', icon: 'none' });
    } finally {
      this.setData({ campusSaving: false });
    }
  },

  _findUser(id) {
    return (this._allUsers || []).filter((u) => u.id === id)[0];
  },
});
