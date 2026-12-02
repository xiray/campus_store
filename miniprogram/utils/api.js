/* 网络层：自动携带小程序会话令牌（服务端同时兼容网页 Cookie 会话） */
const config = require('./config');

const TOKEN_KEY = 'mp_token';
const ADMIN_TOKEN_KEY = 'mp_admin_token';

function getToken() {
  return wx.getStorageSync(TOKEN_KEY) || '';
}

function setToken(token) {
  if (token) wx.setStorageSync(TOKEN_KEY, token);
}

function clearToken() {
  wx.removeStorageSync(TOKEN_KEY);
}

function getAdminToken() {
  return wx.getStorageSync(ADMIN_TOKEN_KEY) || '';
}

function setAdminToken(token) {
  if (token) wx.setStorageSync(ADMIN_TOKEN_KEY, token);
  else wx.removeStorageSync(ADMIN_TOKEN_KEY);
}

function clearAdminToken() {
  wx.removeStorageSync(ADMIN_TOKEN_KEY);
}

function request(path, options) {
  const opts = options || {};
  const method = opts.method || 'GET';
  const url = /^https?:\/\//i.test(path) ? path : config.getBaseUrl() + path;
  const header = Object.assign(
    {
      'Content-Type': 'application/json',
      'x-client': 'miniprogram',
    },
    opts.header || {}
  );
  if (opts.admin) {
    const adminToken = getAdminToken();
    if (adminToken) header['x-monitor-token'] = adminToken;
  } else {
    const token = getToken();
    if (token) header['x-session-token'] = token;
  }

  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method,
      data: opts.data,
      header,
      timeout: opts.timeout || 35000,
      success(res) {
        const data = res.data && typeof res.data === 'object' ? res.data : {};
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(data);
        if (res.statusCode === 401) {
          if (opts.admin) clearAdminToken();
          else clearToken();
        }
        const err = new Error(data.error || '请求失败（' + res.statusCode + '）');
        err.status = res.statusCode;
        err.data = data;
        reject(err);
      },
      fail(e) {
        const err = new Error(
          (e && e.errMsg && e.errMsg.indexOf('timeout') >= 0
            ? '请求超时，检查一下网络和服务地址'
            : '连不上服务器，请检查服务是否启动、地址是否为电脑局域网 IP') +
            '（' +
            config.getBaseUrl() +
            '）'
        );
        err.status = 0;
        reject(err);
      },
    });
  });
}

function get(path, data) {
  let url = path;
  if (data && Object.keys(data).length) {
    const qs = Object.keys(data)
      .filter((k) => data[k] !== '' && data[k] !== undefined && data[k] !== null)
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(data[k]))
      .join('&');
    if (qs) url += (url.indexOf('?') >= 0 ? '&' : '?') + qs;
  }
  return request(url);
}

function post(path, data) {
  return request(path, { method: 'POST', data: data || {} });
}

function put(path, data) {
  return request(path, { method: 'PUT', data: data || {} });
}

function del(path) {
  return request(path, { method: 'DELETE' });
}

function readFileBase64(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (res) => resolve(res.data),
      fail: () => reject(new Error('图片读取失败')),
    });
  });
}

function compress(filePath, quality) {
  return new Promise((resolve) => {
    wx.compressImage({
      src: filePath,
      quality: quality || 76,
      success: (res) => resolve(res.tempFilePath),
      fail: () => resolve(filePath),
    });
  });
}

function toDataUrl(base64) {
  let mime = 'image/jpeg';
  if (base64.indexOf('iVBORw0KGgo') === 0) mime = 'image/png';
  else if (base64.indexOf('UklGR') === 0) mime = 'image/webp';
  return 'data:' + mime + ';base64,' + base64;
}

/** 上传本地文件（multipart），返回服务端解析后的 JSON；语音走这条 */
function uploadFile(path, filePath, name) {
  const url = /^https?:\/\//i.test(path) ? path : config.getBaseUrl() + path;
  const header = { 'x-client': 'miniprogram' };
  const token = getToken();
  if (token) header['x-session-token'] = token;
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url,
      filePath,
      name: name || 'file',
      header,
      timeout: 35000,
      success(res) {
        let data = {};
        try {
          data = JSON.parse(res.data || '{}');
        } catch (e) {}
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(data);
        if (res.statusCode === 401) clearToken();
        const err = new Error(data.error || '上传失败（' + res.statusCode + '）');
        err.status = res.statusCode;
        reject(err);
      },
      fail() {
        reject(new Error('上传失败，检查网络和服务地址（' + config.getBaseUrl() + '）'));
      },
    });
  });
}

/** 上传本地图片，返回 /uploads/xxx 路径 */
async function uploadImage(filePath) {
  const compressed = await compress(filePath, 76);
  let base64 = await readFileBase64(compressed);
  const bytes = Math.floor((base64.length * 3) / 4);
  if (bytes > 5.6 * 1024 * 1024) {
    const retry = await compress(filePath, 48);
    base64 = await readFileBase64(retry);
  }
  const res = await post('/api/upload', { image: toDataUrl(base64) });
  return res.url;
}

/** 把本地图片读成 data URL（AI 写描述用） */
async function imageToDataUrl(filePath) {
  const compressed = await compress(filePath, 76);
  const base64 = await readFileBase64(compressed);
  return toDataUrl(base64);
}

module.exports = {
  TOKEN_KEY,
  ADMIN_TOKEN_KEY,
  request,
  get,
  post,
  put,
  del,
  getToken,
  setToken,
  clearToken,
  getAdminToken,
  setAdminToken,
  clearAdminToken,
  readFileBase64,
  uploadFile,
  uploadImage,
  imageToDataUrl,
};
