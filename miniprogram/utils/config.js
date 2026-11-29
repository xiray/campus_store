/*
 * 默认服务器地址：本机 WLAN IP（192.168.50.227）。
 * 手机和电脑连同一个 Wi-Fi 时可以直接用；换网络或路由器重新分配 IP 后，
 * 改这里的 DEFAULT_BASE_URL，或在小程序「我的 → 服务端地址」里临时改。
 */
const KEY = 'mp_base_url';
const DEFAULT_BASE_URL = 'http://192.168.50.227:3000';
// 老版本默认保存在本机存储里的回环地址，读到就清掉，改用新的局域网默认值
const LEGACY_DEFAULT = 'http://127.0.0.1:3000';

function getBaseUrl() {
  const saved = wx.getStorageSync(KEY);
  if (saved === LEGACY_DEFAULT) {
    wx.removeStorageSync(KEY);
    return DEFAULT_BASE_URL;
  }
  return String(saved || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function setBaseUrl(url) {
  const value = String(url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/i.test(value)) {
    throw new Error('请填写完整地址，例如 ' + DEFAULT_BASE_URL);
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
