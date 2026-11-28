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

const DEFAULT_CATEGORIES = ['数码', '书籍', '服装', '文具', '生活', '运动', '乐器', '其他'];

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
    settings: {
      apiKey: '',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
    },
    stats: { visits: 0, aiCalls: 0 },
    seq: { user: 0, item: 0, app: 0, order: 0, msg: 0, note: 0, log: 0 },
    categories: DEFAULT_CATEGORIES.slice(),
  };
}

let db;
function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    db = Object.assign(emptyDB(), raw);
    db.stats = Object.assign({ visits: 0, aiCalls: 0 }, db.stats || {});
    db.settings = Object.assign(emptyDB().settings, db.settings || {});
    db.seq = Object.assign(emptyDB().seq, db.seq || {});
    if (!Array.isArray(db.categories) || !db.categories.length) db.categories = DEFAULT_CATEGORIES.slice();
  } catch (e) {
    db = emptyDB();
  }
}

let timer = null;
let writing = false;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 80);
  if (timer.unref) timer.unref();
}

function flush() {
  if (writing) return;
  writing = true;
  try {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DB_FILE);
  } catch (e) {
    console.error('[store] 落盘失败', e.message);
  } finally {
    writing = false;
  }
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
  save,
  flush,
  next,
  uid,
  now,
  load,
  sha256,
  DEFAULT_CATEGORIES,
};
