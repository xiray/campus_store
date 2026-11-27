import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

declare global {
  // eslint-disable-next-line no-var
  var __campusDb: DatabaseSync | undefined;
}

export { CATEGORIES, CARBON_FACTORS } from "@/lib/constants";
export type { Category } from "@/lib/constants";

export const DEFAULT_SETTINGS: Record<string, string> = {
  deepseek_api_key: "",
  deepseek_base_url: "https://api.deepseek.com",
  deepseek_model: "deepseek-chat",
  admin_password: "123",
  easter_egg_password: "sasu2026",
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  class_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  contact TEXT NOT NULL DEFAULT '',
  condition INTEGER NOT NULL DEFAULT 90,
  description TEXT NOT NULL DEFAULT '',
  image_path TEXT,
  status TEXT NOT NULL DEFAULT 'on_sale',
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  buyer_id INTEGER NOT NULL,
  seller_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  deduct_quantity INTEGER,
  contact TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  pickup_code TEXT,
  buyer_viewed INTEGER NOT NULL DEFAULT 0,
  buyer_seen_at TEXT,
  seller_seen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER,
  order_id INTEGER,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'comment',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL,
  to_user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(from_user_id, to_user_id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS operation_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status, deleted);
CREATE INDEX IF NOT EXISTS idx_orders_product ON orders(product_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id);
CREATE INDEX IF NOT EXISTS idx_messages_product ON messages(product_id);
CREATE INDEX IF NOT EXISTS idx_messages_order ON messages(order_id);
CREATE INDEX IF NOT EXISTS idx_logs_created ON operation_logs(created_at);
`;

function migrate(db: DatabaseSync) {
  db.exec(SCHEMA);
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    db.prepare("INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)").run(key, value);
  }
  if (!db.prepare("SELECT value FROM settings WHERE key = 'session_secret'").get()) {
    db.prepare("INSERT INTO settings(key, value) VALUES ('session_secret', ?)").run(
      crypto.randomBytes(32).toString("hex"),
    );
  }
  const count = (db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c;
  if (count === 0) seed(db);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(12).toString("hex");
  const hash = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 32).toString("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(test, "hex"));
  } catch {
    return false;
  }
}

function seed(db: DatabaseSync) {
  const now = Date.now();
  const ago = (days: number, hours = 0) => new Date(now - days * 86400000 - hours * 3600000).toISOString();

  const insertUser = db.prepare(
    "INSERT INTO users(username, class_name, password_hash, created_at) VALUES (?, ?, ?, ?)",
  );
  const seedUsers: Array<[string, string, string, string]> = [
    ["张同学", "计科2301班", "123456", ago(26)],
    ["李同学", "软工2302班", "123456", ago(21, 3)],
    ["王同学", "数媒2301班", "123456", ago(16, 5)],
    ["赵同学", "物联网2303班", "123456", ago(9, 2)],
  ];
  for (const [username, className, password, createdAt] of seedUsers) {
    insertUser.run(username, className, hashPassword(password), createdAt);
  }

  const insertProduct = db.prepare(
    `INSERT INTO products(seller_id, title, category, price, quantity, contact, condition, description, image_path, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
  );
  const products: Array<[number, string, string, number, number, string, number, string, string, number]> = [
    [1, "《高等数学》第七版 上下册", "书本教材", 25, 1, "微信 zhang_cs", 85, "笔记齐全，重点章节已用荧光笔标注，没有缺页，适合期末复习。", "on_sale", 6],
    [1, "罗技 M330 无线静音鼠标", "电子数码", 45, 1, "微信 zhang_cs", 95, "自用半年，静音按键手感不错，附赠原装接收器和电池。", "on_sale", 5],
    [2, "26 寸山地自行车", "运动器材", 180, 1, "QQ 1002334", 80, "毕业出，车况良好，刚做过保养，刹车灵敏，可当面验车。", "on_sale", 4],
    [2, "冬季加厚卫衣 L 码", "服装鞋帽", 30, 1, "QQ 1002334", 95, "只穿过两次，洗过一次，宽松版型，男女同款。", "on_sale", 4],
    [3, "LED 护眼台灯", "生活用品", 20, 1, "微信 wang_dm", 90, "三档色温可调，宿舍用很合适，灯管无频闪。", "on_sale", 3],
    [3, "帆布收纳箱 45L", "生活用品", 15, 3, "微信 wang_dm", 80, "搬家囤货必备，可折叠，一次能装下整床被子。", "on_sale", 3],
    [3, "折叠小书桌", "生活用品", 40, 1, "微信 wang_dm", 85, "床上用折叠桌，桌面无划痕，承重稳定。", "on_sale", 2],
    [4, "机械键盘 87 键 青轴", "电子数码", 88, 0, "微信 zhao_iot", 90, "键帽无打油，附赠拔键器和备用轴，敲字超解压。", "sold", 8],
    [4, "四级词汇书 + 历年真题", "书本教材", 12, 1, "微信 zhao_iot", 60, "书角有折痕，真题只做过两套，其余全新。", "on_sale", 7],
    [1, "斯伯丁 7 号篮球", "运动器材", 35, 0, "微信 zhang_cs", 85, "室内打了十几次，气足弹性好，附送打气筒。", "sold", 12],
  ];
  for (const [seller, title, category, price, quantity, contact, condition, description, status, days] of products) {
    insertProduct.run(seller, title, category, price, quantity, contact, condition, description, status, ago(days), ago(days));
  }

  const insertOrder = db.prepare(
    `INSERT INTO orders(product_id, buyer_id, seller_id, quantity, deduct_quantity, contact, message, status, pickup_code, buyer_viewed, buyer_seen_at, seller_seen_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  // 1: 李同学买走张同学的篮球（已完成）
  insertOrder.run(10, 2, 1, 1, 1, "QQ 1002334", "给社团用，周末能取吗？", "approved", "5831", 1, ago(11), ago(11), ago(12), ago(11));
  // 2: 赵同学的键盘被王同学买走（已完成）
  insertOrder.run(8, 3, 4, 1, 1, "微信 wang_dm", "想拿去图书馆用，明天中午可以面交。", "approved", "2048", 1, ago(7), ago(7), ago(8), ago(7));
  // 3: 王同学申请李同学的自行车（待确认）
  insertOrder.run(3, 3, 2, 1, null, "微信 wang_dm", "可以先看看车吗？我住三号宿舍楼。", "pending", null, 0, null, null, ago(1, 4), ago(1, 4));
  // 4: 赵同学想买张同学的鼠标（已同意，未查看）
  insertOrder.run(2, 4, 1, 1, 1, "微信 zhao_iot", "只要一个，今晚可以来取。", "approved", "6690", 0, null, ago(0, 6), ago(0, 8), ago(0, 6));

  const insertMessage = db.prepare(
    "INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  insertMessage.run(10, 1, 2, "给社团用，周末能取吗？", "chat", ago(12));
  insertMessage.run(null, 1, 1, "可以，周六下午三点在体育馆门口见。", "chat", ago(11, 5));
  insertMessage.run(null, 1, 1, "卖家已同意申请，取货密码 5831。", "system", ago(11));
  insertMessage.run(8, 2, 3, "想拿去图书馆用，明天中午可以面交。", "chat", ago(8));
  insertMessage.run(null, 2, 4, "没问题，中午 12 点一食堂门口。", "chat", ago(7, 3));
  insertMessage.run(null, 2, 4, "卖家已同意申请，取货密码 2048。", "system", ago(7));
  insertMessage.run(3, 3, 3, "可以先看看车吗？我住三号宿舍楼。", "chat", ago(1, 4));
  insertMessage.run(2, 4, 4, "只要一个，今晚可以来取。", "chat", ago(0, 8));
  insertMessage.run(null, 4, 1, "卖家已同意申请，取货密码 6690。", "system", ago(0, 6));
  insertMessage.run(1, null, 2, "请问书上的笔记是铅笔还是荧光笔？", "comment", ago(4, 2));
  insertMessage.run(1, null, 1, "是荧光笔，重点章节比较集中～", "comment", ago(4, 1));
  insertMessage.run(3, null, 4, "车锁也一起送吗？", "comment", ago(2));

  const insertReview = db.prepare(
    "INSERT INTO reviews(from_user_id, to_user_id, type, created_at) VALUES (?, ?, ?, ?)",
  );
  insertReview.run(2, 1, "smile", ago(10));
  insertReview.run(1, 2, "smile", ago(10));
  insertReview.run(3, 4, "smile", ago(6));
  insertReview.run(4, 3, "frown", ago(5));
  insertReview.run(3, 1, "smile", ago(2));

  const insertLog = db.prepare(
    "INSERT INTO operation_logs(user_id, username, action, detail, created_at) VALUES (?, ?, ?, ?, ?)",
  );
  const logs: Array<[number, string, string, string, string]> = [
    [1, "张同学", "发布商品", "发布《高等数学》第七版 上下册", ago(6)],
    [2, "李同学", "提交申请", "申请购买《高等数学》第七版 上下册", ago(5, 2)],
    [2, "李同学", "同意申请", "同意 赵同学 购买 26 寸山地自行车", ago(4)],
    [3, "王同学", "发布商品", "发布 LED 护眼台灯", ago(3)],
    [4, "赵同学", "提交申请", "申请购买 罗技 M330 无线静音鼠标", ago(1)],
    [1, "张同学", "同意申请", "同意 赵同学 购买 罗技 M330 无线静音鼠标", ago(0, 6)],
  ];
  for (const [uid, name, action, detail, at] of logs) {
    insertLog.run(uid, name, action, detail, at);
  }
}

export function getDb(): DatabaseSync {
  if (globalThis.__campusDb) return globalThis.__campusDb;
  const dir = path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "app.db"));
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  migrate(db);
  globalThis.__campusDb = db;
  return db;
}
