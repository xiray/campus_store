/* 服务器地址配置：真机调试时改成电脑的局域网 IP，例如 http://192.168.1.5:3000 */
const KEY = 'mp_base_url';
const DEFAULT_BASE_URL = 'http://127.0.0.1:3000';

function getBaseUrl() {
  const saved = wx.getStorageSync(KEY);
  return String(saved || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function setBaseUrl(url) {
  const value = String(url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/i.test(value)) {
    throw new Error('请填写完整地址，例如 http://192.168.1.5:3000');
  }
  wx.setStorageSync(KEY, value);
  return value;
}

function resetBaseUrl() {
  wx.removeStorageSync(KEY);
}

function resolveImage(path) {
  if (!path) return '';
  const p = String(path);
  if (/^(https?:)?\/\//i.test(p) || p.indexOf('data:') === 0) return p;
  if (p.charAt(0) === '/') return getBaseUrl() + p;
  return p;
}

module.exports = {
  DEFAULT_BASE_URL,
  getBaseUrl,
  setBaseUrl,
  resetBaseUrl,
  resolveImage,
};
