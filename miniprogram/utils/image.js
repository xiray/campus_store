/*
 * HTTP 图片兼容层
 *
 * 新版基础库（3.x）在真机上不再加载 http:// 的 <image>，控制台会提示
 * “图片链接不再支持 HTTP 协议，请升级到 HTTPS”。校内演示服务一般只能跑在
 * 局域网 HTTP 上，所以这里用 wx.downloadFile 先把图片落到本地临时文件，
 * 再把 wxfile:// 路径交给 <image> / wx.previewImage，绕过协议限制。
 *
 * - 同一 URL 只下载一次，结果缓存在内存里（App 生命周期内有效）
 * - https 或本地路径原样返回，不产生额外请求
 * - 下载失败时降级返回原 URL，交给调用方/组件兜底
 */
const cache = Object.create(null);
const pending = Object.create(null);

function isHttp(url) {
  return typeof url === 'string' && /^http:\/\//i.test(url);
}

function localize(url) {
  const src = String(url || '');
  if (!isHttp(src)) return Promise.resolve(src);
  if (cache[src]) return Promise.resolve(cache[src]);
  if (pending[src]) return pending[src];
  pending[src] = new Promise((resolve) => {
    wx.downloadFile({
      url: src,
      timeout: 20000,
      success(res) {
        if (res && res.statusCode === 200 && res.tempFilePath) {
          cache[src] = res.tempFilePath;
          resolve(res.tempFilePath);
        } else {
          resolve(src);
        }
      },
      fail() {
        resolve(src);
      },
    });
  }).then((path) => {
    delete pending[src];
    return path;
  });
  return pending[src];
}

/** 逐个转换一组图片地址 */
function localizeList(urls) {
  return Promise.all((urls || []).map((u) => localize(u)));
}

function pick(obj, path) {
  return String(path)
    .split('.')
    .reduce((o, k) => (o == null ? o : o[k]), obj);
}

function put(obj, path, value) {
  const parts = String(path).split('.');
  let target = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (target[parts[i]] == null) return;
    target = target[parts[i]];
  }
  target[parts[parts.length - 1]] = value;
}

/** 把列表里若干字段（支持 item.cover 这类路径）的 HTTP 图片换成本地路径 */
function localizeItems(items, keys) {
  const fields = keys && keys.length ? keys : ['cover'];
  return Promise.all(
    (items || []).map(async (raw) => {
      const copy = Object.assign({}, raw);
      for (let i = 0; i < fields.length; i++) {
        const value = pick(copy, fields[i]);
        if (value) put(copy, fields[i], await localize(value));
      }
      return copy;
    })
  );
}

module.exports = {
  isHttp,
  localize,
  localizeList,
  localizeItems,
};
