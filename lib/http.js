'use strict';
/* HTTP 基础设施：错误类型、JSON 响应、Cookie、请求体解析、参数清洗。零依赖。 */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function fail(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error('[api]', err);
  json(res, status, { error: err.message || '服务器开小差了' });
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const name = part.slice(0, i).trim();
    if (!name) return;
    const value = part.slice(i + 1).trim();
    // 畸形百分号编码不应该让整个请求 500，解析失败就按原值使用
    try {
      out[name] = decodeURIComponent(value);
    } catch (e) {
      out[name] = value;
    }
  });
  return out;
}

function setCookie(res, name, value, maxAgeMs) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAgeMs != null) bits.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  const prev = res.getHeader('Set-Cookie');
  const list = prev ? (Array.isArray(prev) ? prev : [prev]) : [];
  list.push(bits.join('; '));
  res.setHeader('Set-Cookie', list);
}

function clearCookie(res, name) {
  setCookie(res, name, '', 0);
}

const BODY_LIMIT = 14 * 1024 * 1024;

/** 读取完整请求体（Buffer），超过 limit 直接 413。 */
function readBody(req, limit = BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, '内容太大了，请压缩图片后再试'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJSON(req, limit) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch (e) {
    throw new HttpError(400, '请求数据格式有误');
  }
}

/**
 * 最小 multipart/form-data 解析（足够接收 wx.uploadFile 的单文件上传）。
 * 返回 [{ name, filename, type, data }]，data 为 Buffer。
 */
function parseMultipart(req, body) {
  const type = String(req.headers['content-type'] || '');
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(type);
  if (!match) throw new HttpError(400, '上传格式不正确');
  const boundary = Buffer.from('--' + String(match[1] || match[2]).trim());
  const CRLF = Buffer.from('\r\n');
  const parts = [];
  let pos = 0;
  while (pos < body.length) {
    const start = body.indexOf(boundary, pos);
    if (start < 0) break;
    let headStart = start + boundary.length;
    if (body[headStart] === 45 && body[headStart + 1] === 45) break; // 结束标记 --
    if (body[headStart] === 13 && body[headStart + 1] === 10) headStart += 2;
    const headEnd = body.indexOf(Buffer.from('\r\n\r\n'), headStart);
    if (headEnd < 0) break;
    const head = body.slice(headStart, headEnd).toString('utf8');
    const next = body.indexOf(boundary, headEnd + 4);
    if (next < 0) break;
    let dataEnd = next;
    if (body[dataEnd - 2] === 13 && body[dataEnd - 1] === 10) dataEnd -= 2;
    const nameM = /name="([^"]*)"/i.exec(head);
    const fileM = /filename="([^"]*)"/i.exec(head);
    const typeM = /content-type:\s*([^\r\n]+)/i.exec(head);
    parts.push({
      name: nameM ? nameM[1] : '',
      filename: fileM ? fileM[1] : '',
      type: typeM ? typeM[1].trim() : '',
      data: body.slice(headEnd + 4, dataEnd),
    });
    pos = next;
  }
  if (!parts.length) throw new HttpError(400, '没有收到上传内容');
  return parts;
}

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

const int = (v, min, max) => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
};

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

module.exports = {
  HttpError,
  json,
  fail,
  parseCookies,
  setCookie,
  clearCookie,
  readBody,
  readJSON,
  parseMultipart,
  str,
  int,
  clientIp,
};
