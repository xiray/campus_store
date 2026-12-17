'use strict';
/* 上传与静态文件：图片/语音落盘、文件头识别、孤儿文件清理、静态响应。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const { HttpError } = require('./http');

const db = () => store.db;
const UPLOAD_DIR = store.UPLOAD_DIR;

const MAX_IMAGE = 6 * 1024 * 1024;
const MAX_THUMB = 1024 * 1024;
const MAX_AUDIO = 8 * 1024 * 1024;
const THUMB_SUFFIX = '.thumb.jpg';

/* ------------------------------------------------------------------ 图片 */

const IMAGE_RE = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/;

function decodeImageDataURL(data, limit, label) {
  const m = IMAGE_RE.exec(String(data || ''));
  if (!m) throw new HttpError(400, label + '只支持 png / jpg / webp 图片');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw new HttpError(400, label + '数据为空');
  if (buf.length > limit) throw new HttpError(413, label + '不能超过 ' + Math.round(limit / 1024 / 1024) + 'MB');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  return { buf, ext };
}

function saveDataURL(data) {
  const { buf, ext } = decodeImageDataURL(data, MAX_IMAGE, '图片');
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return '/uploads/' + name;
}

/**
 * 保存原图 + 客户端生成的缩略图（可选）。
 * 缩略图按原图文件名派生：abc123.jpg → abc123.thumb.jpg，不需要额外数据字段。
 * 老客户端不传 thumb 时只存原图，thumbUrlOf() 会自动回退到原图。
 */
function saveImageWithThumb(image, thumb) {
  const original = decodeImageDataURL(image, MAX_IMAGE, '图片');
  let thumbBuf = null;
  if (thumb) {
    const parsed = decodeImageDataURL(thumb, MAX_THUMB, '缩略图');
    // 缩略图固定存成 .thumb.jpg，只接受 JPEG；其他格式直接忽略并回退原图，避免扩展名与内容不符
    if (parsed.ext === 'jpg') thumbBuf = parsed.buf;
  }
  const stem = `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
  const name = stem + '.' + original.ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), original.buf);
  let thumbUrl = '';
  if (thumbBuf) {
    fs.writeFileSync(path.join(UPLOAD_DIR, stem + THUMB_SUFFIX), thumbBuf);
    thumbUrl = '/uploads/' + stem + THUMB_SUFFIX;
  }
  return { url: '/uploads/' + name, thumb: thumbUrl || '/uploads/' + name };
}

/** 原图地址 → 缩略图地址；缩略图不存在（老图/老客户端）时回退原图。 */
function thumbUrlOf(url) {
  const s = String(url || '');
  const m = /^\/uploads\/([A-Za-z0-9._-]+)$/.exec(s);
  if (!m) return s;
  const stem = m[1].replace(/\.[^.]+$/, '');
  const thumbName = stem + THUMB_SUFFIX;
  if (thumbName === m[1]) return s;
  try {
    if (fs.existsSync(path.join(UPLOAD_DIR, thumbName))) return '/uploads/' + thumbName;
  } catch (e) {
    /* 读不到就回退原图 */
  }
  return s;
}

/* ------------------------------------------------------------------ 语音 */

const AUDIO_RE = /^data:audio\/(mpeg|mp3|mp4|m4a|aac|wav|x-wav|webm|ogg|amr|flac);base64,([A-Za-z0-9+/=\s]+)$/;
const AUDIO_EXT = {
  mpeg: 'mp3',
  mp3: 'mp3',
  mp4: 'm4a',
  m4a: 'm4a',
  aac: 'aac',
  wav: 'wav',
  'x-wav': 'wav',
  webm: 'webm',
  ogg: 'ogg',
  amr: 'amr',
  flac: 'flac',
};

/**
 * 按文件头判断录音真实格式。
 * 微信开发者工具的 wx.getRecorderManager 常常录出 webm/opus，
 * 但小程序端会按 data:audio/mpeg 上传；如果直接信声明就会
 * 出现“.mp3 里其实是 webm”，播放器按 audio/mpeg 解不出来。
 */
function sniffAudio(buf) {
  if (!buf || buf.length < 4) return null;
  const ascii = (start, end) => buf.slice(start, end).toString('ascii');
  if (ascii(0, 3) === 'ID3') return { ext: 'mp3', mime: 'audio/mpeg' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3)
    return { ext: 'webm', mime: 'audio/webm' };
  if (ascii(0, 4) === 'OggS') return { ext: 'ogg', mime: 'audio/ogg' };
  if (ascii(0, 4) === 'fLaC') return { ext: 'flac', mime: 'audio/flac' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return { ext: 'wav', mime: 'audio/wav' };
  if (ascii(4, 8) === 'ftyp') return { ext: 'm4a', mime: 'audio/mp4' };
  if (ascii(0, 5) === '#!AMR') return { ext: 'amr', mime: 'audio/amr' };
  if (buf[0] === 0xff && (buf[1] & 0xf0) === 0xf0) {
    const layer = (buf[1] >> 1) & 0x03;
    return layer === 0 ? { ext: 'aac', mime: 'audio/aac' } : { ext: 'mp3', mime: 'audio/mpeg' };
  }
  return null;
}

const AUDIO_EXTS = ['.mp3', '.m4a', '.aac', '.wav', '.webm', '.ogg', '.amr', '.flac'];

function audioName(ext) {
  return `voice-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
}

/** 直接拿二进制保存语音（multipart 上传用）。 */
function saveAudioBuffer(buf, declaredMime) {
  if (!buf || !buf.length) throw new HttpError(400, '语音数据为空');
  if (buf.length > MAX_AUDIO) throw new HttpError(413, '一条语音不能超过 8MB');
  const declared = String(declaredMime || '').split('/')[1] || '';
  const sniffed = sniffAudio(buf);
  const ext = sniffed ? sniffed.ext : AUDIO_EXT[declared] || 'mp3';
  const name = audioName(ext);
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return '/uploads/' + name;
}

/** 旧版把语音塞进 JSON 的 data URL，保留兼容。 */
function saveAudioDataURL(data) {
  const m = AUDIO_RE.exec(String(data || ''));
  if (!m) throw new HttpError(400, '语音数据无效');
  const buf = Buffer.from(m[2], 'base64');
  return saveAudioBuffer(buf, 'audio/' + m[1]);
}

function isAudioPath(value) {
  const s = String(value || '');
  if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(s)) return false;
  if (AUDIO_EXTS.indexOf(path.extname(s).toLowerCase()) < 0) return false;
  return fs.existsSync(path.join(UPLOAD_DIR, path.basename(s)));
}

/**
 * 消息里的 audio 字段：新客户端先上传拿地址，旧客户端直接发 data URL，
 * 两种都要能落成磁盘上的 /uploads/xxx。
 */
function storeAudio(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (isAudioPath(s)) return s;
  return saveAudioDataURL(s);
}

/**
 * 修正历史上扩展名与真实内容不一致的语音文件（例如 webm 存成了 .mp3），
 * 同时更新消息里的地址，避免静态服务按错误 Content-Type 返回导致播不出来。
 */
function normalizeAudioFiles() {
  let changed = false;
  db().messages.forEach((msg) => {
    if (!msg.audio || msg.audio.indexOf('/uploads/') !== 0) return;
    const base = path.basename(msg.audio);
    const abs = path.join(UPLOAD_DIR, base);
    let head;
    try {
      const fd = fs.openSync(abs, 'r');
      head = Buffer.alloc(16);
      fs.readSync(fd, head, 0, 16, 0);
      fs.closeSync(fd);
    } catch (e) {
      return;
    }
    const sniffed = sniffAudio(head);
    if (!sniffed) return;
    const currentExt = path.extname(base).toLowerCase().replace('.', '');
    if (currentExt === sniffed.ext) return;
    const nextBase = base.replace(/\.[^.]+$/, '') + '.' + sniffed.ext;
    const nextAbs = path.join(UPLOAD_DIR, nextBase);
    if (nextAbs !== abs && fs.existsSync(nextAbs)) return;
    try {
      fs.renameSync(abs, nextAbs);
    } catch (e) {
      return;
    }
    msg.audio = '/uploads/' + nextBase;
    changed = true;
  });
  if (changed) store.save();
}

/* ------------------------------------------------------------------ 孤儿文件 */

/**
 * 收集数据库里还引用着的上传文件（商品图、聊天语音、头像）。
 * 商品即使已下架/删除也保留，避免误删历史图片。
 */
function referencedUploads() {
  const set = new Set();
  const add = (p) => {
    if (typeof p === 'string' && p.indexOf('/uploads/') === 0) set.add(path.basename(p));
  };
  db().users.forEach((u) => add(u.avatar));
  db().items.forEach((i) => (i.images || []).forEach(add));
  db().messages.forEach((m) => add(m.audio));
  return set;
}

/** 判断某个上传目录里的文件是否被数据库引用（缩略图跟随它的原图）。 */
function isReferencedUpload(name, refs) {
  if (refs.has(name)) return true;
  if (!name.endsWith(THUMB_SUFFIX)) return false;
  const stem = name.slice(0, -THUMB_SUFFIX.length);
  // 原图扩展名可能是 .png/.jpg/.webp，任一 stem 相同的引用都算
  for (const ref of refs) {
    if (ref.replace(/\.[^.]+$/, '') === stem) return true;
  }
  return false;
}

/**
 * 删除没有数据库引用的上传文件。
 * graceMs 内刚写入的文件不动：可能刚上传成功、消息/商品还没存进 db。
 */
function sweepOrphans(graceMs = 24 * 3600 * 1000) {
  const refs = referencedUploads();
  const now = Date.now();
  let removed = 0;
  let bytes = 0;
  let names = [];
  try {
    names = fs.readdirSync(UPLOAD_DIR);
  } catch (e) {
    return { removed, bytes };
  }
  names.forEach((name) => {
    if (isReferencedUpload(name, refs)) return;
    const abs = path.join(UPLOAD_DIR, name);
    let st;
    try {
      st = fs.statSync(abs);
    } catch (e) {
      return;
    }
    if (!st.isFile()) return;
    if (now - st.mtimeMs < graceMs) return;
    try {
      fs.unlinkSync(abs);
      removed += 1;
      bytes += st.size;
    } catch (e) {}
  });
  return { removed, bytes };
}

/* ------------------------------------------------------------------ 静态文件 */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.amr': 'audio/amr',
  '.flac': 'audio/flac',
};

function sendFile(res, absPath, ext) {
  fs.readFile(absPath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    const isHtml = ext === '.html';
    let contentType = MIME[ext] || 'application/octet-stream';
    // 语音文件按真实内容返回类型，避免 .mp3 里其实是 webm 时播不出来
    if (AUDIO_EXTS.indexOf(ext) >= 0) {
      const sniffed = sniffAudio(buf);
      if (sniffed) contentType = sniffed.mime;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': buf.length,
      'Cache-Control': isHtml ? 'no-store' : 'public, max-age=120',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(buf);
  });
}

module.exports = {
  IMAGE_RE,
  MAX_IMAGE,
  MAX_THUMB,
  MAX_AUDIO,
  saveDataURL,
  saveImageWithThumb,
  thumbUrlOf,
  sniffAudio,
  AUDIO_EXTS,
  saveAudioBuffer,
  saveAudioDataURL,
  storeAudio,
  isAudioPath,
  normalizeAudioFiles,
  referencedUploads,
  sweepOrphans,
  MIME,
  sendFile,
};
