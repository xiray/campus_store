'use strict';
/* 极简 JSON 数据层：内存对象 + 防抖落盘，单进程足够。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DB_FILE = path.join(DATA_DIR, 'db.json');
const DB_TMP_FILE = DB_FILE + '.tmp';

const DEFAULT_CATEGORIES = ['数码', '书籍', '服装', '文具', '生活', '运动', '乐器', '其他'];
// 注册时的校区核验：4 位校区码 + 4 位校区密码，可在管理后台修改
const DEFAULT_CAMPUS_CODE = /^\d{4}$/.test(process.env.CAMPUS_CODE || '') ? process.env.CAMPUS_CODE : '1234';
const DEFAULT_CAMPUS_PASSWORD = /^\d{4}$/.test(process.env.CAMPUS_PASSWORD || '') ? process.env.CAMPUS_PASSWORD : '5678';

function emptyDB() {
  return {
    users: [],
    items: [],
    applications: [],
    orders: [],
    messages: [],
    notifications: [],
    favorites: [],
    logs: [],
    sessions: {},
    // 校区列表：注册时按 code + password 核验；legacy 标记管理后台里的「默认校区」
    campuses: [],
    settings: {
      apiKey: '',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      campusCode: DEFAULT_CAMPUS_CODE,
      campusPassword: DEFAULT_CAMPUS_PASSWORD,
    },
    stats: { visits: 0, aiCalls: 0 },
    seq: { user: 0, item: 0, app: 0, order: 0, msg: 0, note: 0, log: 0, campus: 0 },
    categories: DEFAULT_CATEGORIES.slice(),
  };
}

let db;
/** 最近一次读库/写盘失败的原因；正常时为 null。health() 会把它暴露给健康检查。 */
let storageError = null;

/** 结构校验：至少要能确认根节点是对象、已知的集合字段类型没被写坏。 */
function validateDB(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('根节点不是对象');
  const base = emptyDB();
  Object.keys(base).forEach((key) => {
    if (!(key in raw)) return;
    if (Array.isArray(base[key]) && !Array.isArray(raw[key])) throw new Error('字段 ' + key + ' 应为数组');
  });
  if ('sessions' in raw && (!raw.sessions || typeof raw.sessions !== 'object' || Array.isArray(raw.sessions))) {
    throw new Error('字段 sessions 应为对象');
  }
  return raw;
}

/** 把损坏的库文件原样复制一份，原文件保持不动，方便事后人工恢复。 */
function backupCorruptFile(reason) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(DATA_DIR, 'db.corrupt-' + stamp + '.json');
  fs.copyFileSync(DB_FILE, backup);
  return backup;
}

/** 用默认值补齐读到的库（空库也走这里）：settings / seq / 分类 / 多校区迁移。 */
function normalizeLoaded(raw) {
  db = Object.assign(emptyDB(), raw);
  db.stats = Object.assign({ visits: 0, aiCalls: 0 }, db.stats || {});
  db.settings = Object.assign(emptyDB().settings, db.settings || {});
  // 老库没有校区核验字段（或字段被改坏）时补回默认值，避免注册被意外锁死
  if (!/^\d{4}$/.test(String(db.settings.campusCode || ''))) db.settings.campusCode = DEFAULT_CAMPUS_CODE;
  if (!/^\d{4}$/.test(String(db.settings.campusPassword || ''))) db.settings.campusPassword = DEFAULT_CAMPUS_PASSWORD;
  db.seq = Object.assign(emptyDB().seq, db.seq || {});
  if (!Array.isArray(db.categories) || !db.categories.length) db.categories = DEFAULT_CATEGORIES.slice();
  // 多校区：老数据没有 campuses 时，把原来的单个校区码迁移成「默认校区」
  if (!Array.isArray(db.campuses)) db.campuses = [];
  if (!db.campuses.length) {
    db.seq.campus = (db.seq.campus || 0) + 1;
    db.campuses.push({
      id: 'c' + db.seq.campus,
      name: '默认校区',
      code: db.settings.campusCode,
      password: db.settings.campusPassword,
      createdAt: Date.now(),
      legacy: true,
    });
  }
  // 始终让 settings.campusCode/campusPassword 与默认校区保持一致
  const legacy = db.campuses.find((c) => c && c.legacy) || db.campuses[0];
  db.campuses.forEach((c) => {
    if (c && c !== legacy) delete c.legacy;
  });
  if (legacy) {
    legacy.legacy = true;
    db.settings.campusCode = legacy.code;
    db.settings.campusPassword = legacy.password;
  }
}

/**
 * 读库。
 * - 文件不存在：首次启动，使用空库；
 * - 读到了但解析/校验失败：先把坏文件复制成 db.corrupt-*.json，再抛错让进程拒绝启动。
 *   旧实现会静默换成空库，下一次写入就会把损坏前的全部数据覆盖掉，这里绝不这样做。
 */
function load() {
  let text;
  try {
    text = fs.readFileSync(DB_FILE, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') {
      normalizeLoaded({});
      storageError = null;
      return;
    }
    storageError = '读取数据文件失败：' + e.message;
    throw new Error('[store] ' + storageError + '（' + DB_FILE + '）。为避免覆盖数据，服务拒绝启动。');
  }
  try {
    const raw = validateDB(JSON.parse(text));
    normalizeLoaded(raw);
    storageError = null;
  } catch (e) {
    let backup = '';
    let backupErr = '';
    try {
      backup = backupCorruptFile(e.message);
    } catch (be) {
      backupErr = be.message;
    }
    storageError =
      '数据文件无法解析（' + e.message + '）；原文件保持不动' +
      (backup ? '，已备份到 ' + backup : '，备份也失败了（' + backupErr + '）') +
      '。请修复或恢复后重启，服务未写入任何数据。';
    console.error('[store] ' + storageError);
    throw new Error('[store] ' + storageError + ' 文件：' + DB_FILE);
  }
}

let timer = null;
let retryTimer = null;
let writing = false;
let dirty = false;
const RETRY_MS = 2000;

function schedule() {
  // 写盘失败后正在退避：先不排新的定时器，等重试定时器到点再试
  if (retryTimer) return;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 80);
  if (timer.unref) timer.unref();
}

/** 标记有改动并安排落盘；80ms 内的连续写入合并成一次。 */
function save() {
  dirty = true;
  schedule();
}

/**
 * 立即落盘。
 * 如果上一轮写还没结束，先保留 dirty 并重新排队——旧实现直接 return，
 * 此时定时器已经清掉，最后一批改动就会永远留在内存里。
 */
function flush() {
  if (writing) {
    schedule();
    return;
  }
  if (!dirty) return;
  writing = true;
  dirty = false;
  try {
    // 先写临时文件并 fsync，再原子重命名：断电或崩溃时不会留下写了一半的 db.json
    const fd = fs.openSync(DB_TMP_FILE, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(db, null, 1));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(DB_TMP_FILE, DB_FILE);
    try {
      const dirFd = fs.openSync(DATA_DIR, 'r');
      try {
        fs.fsyncSync(dirFd);
      } finally {
        fs.closeSync(dirFd);
      }
    } catch (e) {
      /* 部分文件系统不支持对目录 fsync，忽略即可 */
    }
    storageError = null;
  } catch (e) {
    dirty = true;
    storageError = '落盘失败：' + e.message;
    console.error('[store] 落盘失败', e.message);
    // 写失败后不要每 80ms 重试刷屏，退避一段时间再试
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        flush();
      }, RETRY_MS);
      if (retryTimer.unref) retryTimer.unref();
    }
  } finally {
    writing = false;
  }
}

/** 供 /api/health 使用：数据目录/上传目录是否可写、磁盘余量、最近一次存储错误。 */
function health() {
  const result = {
    ok: true,
    writable: true,
    uploadsWritable: true,
    freeBytes: null,
    error: storageError || null,
  };
  try {
    fs.accessSync(DATA_DIR, fs.constants.W_OK);
    fs.accessSync(UPLOAD_DIR, fs.constants.W_OK);
  } catch (e) {
    result.writable = false;
    result.uploadsWritable = false;
    result.error = result.error || '数据目录不可写：' + e.message;
  }
  try {
    if (fs.statfsSync) {
      const st = fs.statfsSync(DATA_DIR);
      result.freeBytes = Number(st.bavail) * Number(st.bsize);
    }
  } catch (e) {
    /* 某些平台没有 statfs，忽略磁盘余量 */
  }
  if (storageError || !result.writable || !result.uploadsWritable) result.ok = false;
  return result;
}

function next(kind) {
  db.seq[kind] = (db.seq[kind] || 0) + 1;
  return db.seq[kind];
}

function uid(prefix, kind) {
  return prefix + next(kind);
}

function now() {
  return Date.now();
}

function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

load();

module.exports = {
  ROOT,
  DATA_DIR,
  UPLOAD_DIR,
  DB_FILE,
  get db() { return db; },
  get storageError() { return storageError; },
  save,
  flush,
  health,
  next,
  uid,
  now,
  load,
  sha256,
  DEFAULT_CATEGORIES,
};
