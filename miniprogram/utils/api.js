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

/* ------------------------------------------------------------------ 缩略图
 * 列表卡片不需要原图。用离屏 canvas 把图缩到最长边 360px 的 JPEG 缩略图，
 * 随原图一起上传；服务端会存成 <原图名>.thumb.jpg 并在列表接口里返回。
 * 基础库不支持 / 生成失败时返回空串，服务端会自动回退原图，不影响上传。
 */
const THUMB_MAX_EDGE = 360;

function readImageInfo(src) {
  return new Promise((resolve) => {
    wx.getImageInfo({ src, success: resolve, fail: () => resolve(null) });
  });
}

function canvasToJpegDataUrl(canvas, quality) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      if (typeof canvas.toDataURL === 'function') {
        const url = canvas.toDataURL('image/jpeg', quality);
        if (typeof url === 'string' && url.indexOf('data:image/') === 0) return finish(url);
      }
    } catch (e) {}
    if (typeof wx.canvasToTempFilePath === 'function') {
      wx.canvasToTempFilePath({
        canvas,
        fileType: 'jpg',
        quality,
        success(res) {
          if (!res || !res.tempFilePath) return finish('');
          readFileBase64(res.tempFilePath).then((b64) => finish(toDataUrl(b64)), () => finish(''));
        },
        fail() {
          finish('');
        },
      });
    } else {
      finish('');
    }
  });
}

async function makeThumbDataUrl(filePath) {
  try {
    if (typeof wx.createOffscreenCanvas !== 'function') return '';
    const info = await readImageInfo(filePath);
    if (!info || !info.width || !info.height) return '';
    const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(info.width, info.height));
    const w = Math.max(1, Math.round(info.width * scale));
    const h = Math.max(1, Math.round(info.height * scale));
    const canvas = wx.createOffscreenCanvas({ type: '2d', width: w, height: h });
    const img = canvas.createImage();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('缩略图解码失败'));
      img.src = filePath;
    });
    const ctx = canvas.getContext('2d');
    // JPEG 不支持透明，先铺白底，避免 PNG 透明区域变黑
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = await canvasToJpegDataUrl(canvas, 0.72);
    // 缩略图反而比合理体积还大时放弃，交给服务端回退原图
    if (!dataUrl || dataUrl.length > 480 * 1024) return '';
    return dataUrl;
  } catch (e) {
    return '';
  }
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
  const thumb = await makeThumbDataUrl(compressed);
  const payload = { image: toDataUrl(base64) };
  if (thumb) payload.thumb = thumb;
  const res = await post('/api/upload', payload);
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
  makeThumbDataUrl,
  imageToDataUrl,
};
