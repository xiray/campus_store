'use strict';
/* 生成演示数据（可选）：node seed.js  [--force]
 * 会覆盖 data/db.json；图片使用矢量插图写入 data/uploads。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA = path.join(__dirname, 'data');
const UPLOAD = path.join(DATA, 'uploads');
fs.mkdirSync(UPLOAD, { recursive: true });
const DB_FILE = path.join(DATA, 'db.json');
const force = process.argv.includes('--force');
if (fs.existsSync(DB_FILE) && !force) {
  const cur = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (cur.users && cur.users.length) {
    console.log('已有用户数据，跳过 seed（需要重置请加 --force）');
    process.exit(0);
  }
}

const now = Date.now();
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');

const users = [
  { id: 'u1', username: 'linxm', realName: '林小满', className: '高三(1)班', color: '#188a5a', repSum: 46, repCount: 10 },
  { id: 'u2', username: 'chenzx', realName: '陈知行', className: '高二(4)班', color: '#3f6fa8', repSum: 19, repCount: 4 },
  { id: 'u3', username: 'suqing', realName: '苏晴', className: '高三(6)班', color: '#c9734b', repSum: 32, repCount: 7 },
  { id: 'u4', username: 'zhouya', realName: '周予安', className: '高一(2)班', color: '#8a6bb5', repSum: 8, repCount: 2 },
  { id: 'u5', username: 'hejs', realName: '何嘉树', className: '高二(1)班', color: '#b08b2e', repSum: 0, repCount: 0 },
].map((u) => {
  const salt = crypto.randomBytes(16).toString('hex');
  return { ...u, salt, passwordHash: hash('123456', salt), passwordPlain: '123456', createdAt: now - 30 * DAY + Math.random() * 5 * DAY };
});

/* ---------------------------------------------------- 商品插图（SVG） */
const head = (bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><rect width="1200" height="900" fill="${bg}"/>`;
const tag = (t, c) =>
  `<text x="80" y="118" font-family="ui-monospace,monospace" font-size="30" letter-spacing="6" fill="${c}">${t}</text>`;

function keyboardSVG() {
  let keys = '';
  const rows = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5, 1],
    [1.8, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.2, 1],
    [2.2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.8],
  ];
  let y = 0;
  rows.forEach((row, ri) => {
    let x = 0;
    row.forEach((w, ci) => {
      const wid = 46 * w;
      const accent = (ri === 0 && ci === 0) || (ri === 3 && ci === 11);
      keys += `<rect x="${x}" y="${y}" width="${wid - 6}" height="46" rx="9" fill="${accent ? '#e8962a' : ri === 0 ? '#2c4036' : '#26382f'}" stroke="#3a4f43" stroke-width="1.5"/>`;
      x += wid;
    });
    y += 56;
  });
  const space = `<rect x="${(46 * 14 - 6) / 2 - 140}" y="${y}" width="280" height="44" rx="9" fill="#26382f" stroke="#3a4f43" stroke-width="1.5"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><defs><linearGradient id="kg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d3129"/><stop offset="1" stop-color="#14231d"/></linearGradient></defs>
  <rect width="1200" height="900" fill="url(#kg)"/>
  <circle cx="1050" cy="120" r="230" fill="#22392f" opacity=".55"/>
  <circle cx="120" cy="800" r="190" fill="#22392f" opacity=".45"/>
  ${tag('KEYBOARD · 87 KEYS', '#5f7a6c')}
  <g transform="translate(120 250)">
    <rect x="-24" y="-20" width="${46 * 14 + 28}" height="${y + 96}" rx="34" fill="#1a2a23" stroke="#2f4539" stroke-width="2"/>
    ${keys}${space}
    <text x="${(46 * 14) / 2}" y="${y + 84}" text-anchor="middle" font-family="ui-monospace,monospace" font-size="22" letter-spacing="4" fill="#5f7a6c">CAMPUS LOOP</text>
  </g>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#dfeee6" opacity=".9">机械键盘 · 青轴</text>
  </svg>`;
}

function lampSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><defs>
  <radialGradient id="glow" cx=".5" cy=".2" r=".8"><stop offset="0" stop-color="#ffcf7d" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf7d" stop-opacity="0"/></radialGradient>
  <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd792" stop-opacity=".5"/><stop offset="1" stop-color="#ffd792" stop-opacity="0"/></linearGradient>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16211f"/><stop offset="1" stop-color="#0f1715"/></linearGradient></defs>
  <rect width="1200" height="900" fill="url(#bg)"/>
  <rect x="0" y="700" width="1200" height="200" fill="#1b2926"/>
  <circle cx="740" cy="380" r="420" fill="url(#glow)"/>
  <polygon points="620,410 880,410 1010,760 470,760" fill="url(#beam)"/>
  ${tag('DESK LAMP · WARM', '#6d8b7e')}
  <g stroke-linecap="round">
    <ellipse cx="640" cy="730" rx="180" ry="26" fill="#24352f"/>
    <rect x="625" y="470" width="30" height="250" rx="15" fill="#2f463c"/>
    <path d="M640 500 L640 330 L800 230" stroke="#2f463c" stroke-width="26" fill="none"/>
    <path d="M700 170 L900 350 L540 350 Z" fill="#e8962a"/>
    <path d="M700 170 L900 350 L540 350 Z" fill="none" stroke="#ffc36b" stroke-width="5"/>
    <rect x="688" y="330" width="120" height="26" rx="13" fill="#ffcf7d"/>
  </g>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#e9f1ed" opacity=".9">宿舍台灯 · 三档调光</text>
  </svg>`;
}

function bookSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#efe8da"/>
  <circle cx="1010" cy="170" r="220" fill="#e5dccb"/>
  <circle cx="120" cy="780" r="160" fill="#e5dccb"/>
  ${tag('BOOKS · VOL.7', '#9a8f7b')}
  <g transform="translate(320 220) rotate(-5 300 320)">
    <rect x="0" y="470" width="620" height="96" rx="12" fill="#c9734b"/>
    <rect x="40" y="440" width="620" height="40" rx="8" fill="#faf6ec"/>
    <rect x="24" y="360" width="560" height="92" rx="12" fill="#188a5a"/>
    <rect x="58" y="332" width="560" height="36" rx="8" fill="#faf6ec"/>
    <rect x="60" y="248" width="500" height="92" rx="12" fill="#1c2320"/>
    <rect x="60" y="248" width="14" height="92" rx="7" fill="#4a5c53"/>
    <text x="330" y="310" text-anchor="middle" font-family="'Songti SC','SimSun',serif" font-size="48" fill="#f4efe4">高等数学</text>
    <text x="330" y="348" text-anchor="middle" font-family="ui-monospace,monospace" font-size="20" letter-spacing="3" fill="#f4efe4" opacity=".55">第七版 · 上 / 下</text>
  </g>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#3a352c" opacity=".85">教材 · 几乎全新</text>
  </svg>`;
}

function ballSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#e8962a"/>
  <circle cx="1010" cy="780" r="260" fill="#d9871f" opacity=".55"/>
  <circle cx="150" cy="160" r="150" fill="#f0a63e" opacity=".7"/>
  ${tag('BASKETBALL · SIZE 7', '#7a4b0c')}
  <circle cx="600" cy="470" r="250" fill="#d9682b"/>
  <circle cx="600" cy="470" r="250" fill="none" stroke="#a44a1a" stroke-width="10"/>
  <path d="M350 470h500M600 220v500M420 300c120 90 120 250 0 340M780 300c-120 90-120 250 0 340" stroke="#5c2b10" stroke-width="9" fill="none"/>
  <path d="M350 470h500" stroke="#5c2b10" stroke-width="9"/>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#5c2b10" opacity=".9">校队训练球 · 7 号</text>
  </svg>`;
}

function jacketSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#e9eee8"/>
  <circle cx="980" cy="200" r="220" fill="#dfe7e0"/>
  ${tag('VARSITY JACKET · M', '#7f8f85')}
  <line x1="600" y1="70" x2="600" y2="150" stroke="#9aa8a2" stroke-width="8"/>
  <path d="M500 170 Q600 110 700 170" stroke="#9aa8a2" stroke-width="14" fill="none" stroke-linecap="round"/>
  <path d="M420 210 L330 270 L250 520 L360 580 L400 430 L400 760 L800 760 L800 430 L840 580 L950 520 L870 270 L780 210 L600 300 Z" fill="#1c2320"/>
  <path d="M420 210 L600 300 L780 210 L740 180 L600 250 L460 180 Z" fill="#f4efe4"/>
  <path d="M250 520 L360 580 L340 600 L230 545 Z" fill="#188a5a"/>
  <path d="M950 520 L840 580 L860 600 L970 545 Z" fill="#188a5a"/>
  <rect x="400" y="720" width="400" height="40" fill="#188a5a"/>
  <circle cx="720" cy="420" r="42" fill="#f4efe4"/>
  <text x="720" y="433" text-anchor="middle" font-family="ui-monospace,monospace" font-size="30" font-weight="700" fill="#1c2320">01</text>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#2c3831" opacity=".85">校服外套 · 春秋款</text>
  </svg>`;
}

function guitarSVG() {
  let strings = '';
  for (let i = 0; i < 6; i++) strings += `<line x1="${470 + i * 12}" y1="300" x2="${470 + i * 12}" y2="720" stroke="#e8dcc0" stroke-width="1.6" opacity=".65"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#f0e2cd"/>
  <circle cx="1000" cy="150" r="240" fill="#e6d3b8"/>
  ${tag('ACOUSTIC GUITAR · 38"', '#9c8464')}
  <g transform="translate(150 40) rotate(8 450 410)">
    <path d="M600 250 L650 250 L672 470 C740 470 800 540 800 620 C800 720 730 790 640 790 C560 790 500 740 470 670 C440 600 470 520 520 480 L540 250 Z" fill="#b8743f"/>
    <path d="M600 250 L650 250 L672 470 C740 470 800 540 800 620 C800 720 730 790 640 790 C560 790 500 740 470 670 C440 600 470 520 520 480 L540 250 Z" fill="none" stroke="#8c5127" stroke-width="6"/>
    <circle cx="620" cy="590" r="72" fill="#3a2414"/>
    <circle cx="620" cy="590" r="88" fill="none" stroke="#e8dcc0" stroke-width="6"/>
    <rect x="500" y="110" width="52" height="360" rx="12" fill="#7a4724"/>
    <rect x="486" y="60" width="80" height="90" rx="14" fill="#3a2414"/>
    <text x="470" y="470" font-family="'PingFang SC',sans-serif" font-size="26" fill="#f4efe4" opacity=".8" transform="rotate(-90 470 470)">拾集</text>
    ${strings}
  </g>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#3a3226" opacity=".85">民谣吉他 · 38 寸</text>
  </svg>`;
}

function headphoneSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#dfe6ef"/>
  <circle cx="980" cy="740" r="250" fill="#d0dae8"/>
  ${tag('HEADPHONES · ANC', '#7d8ca0')}
  <path d="M330 520 A270 270 0 0 1 870 520" stroke="#1c2320" stroke-width="52" fill="none" stroke-linecap="round"/>
  <path d="M330 520 A270 270 0 0 1 870 520" stroke="#3f6fa8" stroke-width="18" fill="none" stroke-linecap="round"/>
  <rect x="270" y="480" width="130" height="190" rx="58" fill="#1c2320"/>
  <rect x="800" y="480" width="130" height="190" rx="58" fill="#1c2320"/>
  <rect x="300" y="512" width="70" height="126" rx="34" fill="#3f6fa8"/>
  <rect x="830" y="512" width="70" height="126" rx="34" fill="#3f6fa8"/>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#2b3440" opacity=".85">降噪耳机 · 无线</text>
  </svg>`;
}

function stationerySVG() {
  const pencils = [
    ['#188a5a', -18, 300, 260],
    ['#e8962a', 6, 520, 300],
    ['#c94f3d', 22, 740, 240],
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#e7f0e8"/>
  <circle cx="180" cy="160" r="170" fill="#d8e8dc"/>
  ${tag('STATIONERY SET', '#7e9885')}
  ${pencils
    .map(
      ([c, r, x, y]) => `<g transform="translate(${x} ${y}) rotate(${r})">
      <rect x="0" y="0" width="54" height="330" rx="8" fill="${c}"/>
      <polygon points="0,0 54,0 27,-58" fill="#f0cf9b"/>
      <polygon points="20,-42 34,-42 27,-58" fill="#3a352c"/>
      <rect x="0" y="300" width="54" height="30" fill="#f4efe4" opacity=".7"/>
    </g>`
    )
    .join('')}
  <g transform="translate(560 250) rotate(-4)">
    <rect width="420" height="520" rx="18" fill="#faf7ee" stroke="#d9cdb8" stroke-width="3"/>
    <rect x="0" y="0" width="420" height="80" rx="18" fill="#188a5a"/>
    <text x="28" y="52" font-family="'PingFang SC',sans-serif" font-size="30" fill="#f4efe4">错题本</text>
    <line x1="40" y1="150" x2="380" y2="150" stroke="#e2d8c5" stroke-width="3"/>
    <line x1="40" y1="230" x2="380" y2="230" stroke="#e2d8c5" stroke-width="3"/>
    <line x1="40" y1="310" x2="380" y2="310" stroke="#e2d8c5" stroke-width="3"/>
    <line x1="40" y1="390" x2="380" y2="390" stroke="#e2d8c5" stroke-width="3"/>
    <line x1="40" y1="470" x2="380" y2="470" stroke="#e2d8c5" stroke-width="3"/>
  </g>
  <text x="80" y="820" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="40" fill="#2c3831" opacity=".85">文具大礼包 · 全新</text>
  </svg>`;
}

const files = {
  'kbd.svg': keyboardSVG(),
  'lamp.svg': lampSVG(),
  'book.svg': bookSVG(),
  'ball.svg': ballSVG(),
  'jacket.svg': jacketSVG(),
  'guitar.svg': guitarSVG(),
  'headphone.svg': headphoneSVG(),
  'stationery.svg': stationerySVG(),
};
Object.entries(files).forEach(([name, svg]) => fs.writeFileSync(path.join(UPLOAD, name), svg, 'utf8'));

/* ---------------------------------------------------- 商品 / 申请 / 订单 */
const items = [
  {
    id: 'i1', sellerId: 'u1', title: '87 键机械键盘 青轴 白色背光',
    description:
      '自用一年多的 87 键机械键盘，青轴，敲字手感清脆，白色背光。\n键帽没有油光，功能全好，附原装数据线和拔键器。宿舍用有点吵，换了静音轴所以出掉。\n校内面交，可以带电脑当面试打，满意再拿走。',
    condition: 9, qty: 1, stock: 1, price: 168, category: '数码', images: ['/uploads/kbd.svg'], createdAt: now - 3 * HOUR, status: 'active',
  },
  {
    id: 'i2', sellerId: 'u1', title: '宿舍台灯 三档调光 护眼',
    description:
      '宿舍床头用的台灯，三档亮度，暖光不刺眼，晚上看书刚好。\n用了半年，灯罩没有磕碰，底座有一点点使用痕迹（照片能看到）。带原装充电线。\n现在换到上床下桌，用不上了，便宜出给需要的同学。',
    condition: 8, qty: 2, stock: 1, price: 35, category: '生活', images: ['/uploads/lamp.svg'], createdAt: now - 26 * HOUR, status: 'active',
  },
  {
    id: 'i3', sellerId: 'u2', title: '高等数学 第七版 上下册 教材',
    description:
      '同济版高数第七版，上下两册一起出。\n上册前几章有少量铅笔笔记，可以擦掉；下册几乎没翻过。没有缺页、没有泡水。\n期末周急用的话今晚就能在图书馆门口给你。',
    condition: 9, qty: 2, stock: 2, price: 28, category: '书籍', images: ['/uploads/book.svg'], createdAt: now - 6 * HOUR, status: 'active',
  },
  {
    id: 'i4', sellerId: 'u2', title: '校队训练篮球 7 号 手感好',
    description:
      '校队训练用的 7 号球，打了半个学期，表皮有正常磨损，气密性很好，不用频繁打气。\n室内场用得多，室外塑胶场也能打。\n毕业班清宿舍，45 出，附一个球袋。',
    condition: 7, qty: 1, stock: 1, price: 45, category: '运动', images: ['/uploads/ball.svg'], createdAt: now - 2 * DAY, status: 'active',
  },
  {
    id: 'i5', sellerId: 'u3', title: '校服外套 春秋款 M 码',
    description:
      '校服外套春秋款，M 码，身高 160~170 都可以穿。\n只穿过几次，洗过一次，没有起球没有勾丝，拉链顺滑。\n学校活动要统一着装的时候临时买的，现在用不上了。',
    condition: 8, qty: 1, stock: 1, price: 60, category: '服装', images: ['/uploads/jacket.svg'], createdAt: now - 30 * HOUR, status: 'active',
  },
  {
    id: 'i6', sellerId: 'u3', title: '民谣吉他 38 寸 初学款 送琴包',
    description:
      '38 寸民谣吉他，初学够用，弦距调过，按起来不费手。\n面板有一点轻微划痕，不影响音色。琴颈没有变形，音准正常。\n送琴包、变调夹、备用弦，可以当面弹一段再决定。',
    condition: 7, qty: 1, stock: 1, price: 320, category: '乐器', images: ['/uploads/guitar.svg'], createdAt: now - 4 * DAY, status: 'active',
  },
  {
    id: 'i7', sellerId: 'u4', title: '无线降噪耳机 头戴式 续航 30h',
    description:
      '头戴式无线降噪耳机，图书馆自习神器，开降噪基本听不到空调声。\n续航实测 28 小时左右，耳罩没有掉皮，头梁轻微使用痕迹。\n配收纳盒和 Type-C 线，可以当面连手机试听。',
    condition: 8, qty: 1, stock: 1, price: 260, category: '数码', images: ['/uploads/headphone.svg'], createdAt: now - 5 * HOUR, status: 'active',
  },
  {
    id: 'i8', sellerId: 'u5', title: '文具大礼包 全新 错题本 + 中性笔',
    description:
      '开学囤多了的文具，全新没拆：A5 错题本两本、中性笔六支、荧光笔一支、便利贴两包。\n原价 30 多，18 打包出，也可以单拿错题本。\n课间在高三楼一楼就能给你，不用等快递。',
    condition: 10, qty: 3, stock: 3, price: 18, category: '文具', images: ['/uploads/stationery.svg'], createdAt: now - 3 * DAY, status: 'active',
  },
];

const applications = [
  {
    id: 'a1', itemId: 'i2', buyerId: 'u4', sellerId: 'u1', qty: 1,
    note: '今晚在二教楼下可以吗？我上晚自习到九点。',
    status: 'approved', createdAt: now - 2 * HOUR, decidedAt: now - HOUR, ackBuyer: false, orderId: 'o1',
  },
  {
    id: 'a2', itemId: 'i1', buyerId: 'u3', sellerId: 'u1', qty: 1,
    note: '键盘还在吗？想要，明天中午可以面交。',
    status: 'pending', createdAt: now - 100 * MIN, ackBuyer: false, orderId: null,
  },
  {
    id: 'a3', itemId: 'i1', buyerId: 'u5', sellerId: 'u1', qty: 1,
    note: '', status: 'rejected', reason: '已经有同学先约了面交', createdAt: now - 5 * HOUR, decidedAt: now - 4 * HOUR, ackBuyer: true, orderId: null,
  },
  {
    id: 'a4', itemId: 'i7', buyerId: 'u1', sellerId: 'u4', qty: 1,
    note: '降噪效果怎么样？宿舍有人打电话能挡住吗？',
    status: 'pending', createdAt: now - 40 * MIN, ackBuyer: false, orderId: null,
  },
];

const orders = [
  {
    id: 'o1', itemId: 'i2', applicationId: 'a1', buyerId: 'u4', sellerId: 'u1', qty: 1, unitPrice: 35,
    createdAt: now - HOUR, status: 'active', rated: { seller: 5 },
  },
];

const messages = [
  { id: 'm1', orderId: 'o1', fromId: 'u1', text: '你好，台灯今晚可以给你，二教楼下 7 点方便吗？', createdAt: now - 52 * MIN },
  { id: 'm2', orderId: 'o1', fromId: 'u4', text: '方便的！我带现金，到时候怎么找你？', createdAt: now - 47 * MIN },
  { id: 'm3', orderId: 'o1', fromId: 'u1', text: '我穿绿色外套，在二教正门口等。灯和充电线一起带过去。', createdAt: now - 41 * MIN },
];

const notifications = [
  { id: 'n1', userId: 'u1', type: 'apply', text: '苏晴 想买《87 键机械键盘 青轴 白色背光》×1：键盘还在吗？想要，明天中午可以面交', createdAt: now - 100 * MIN, read: false, link: 'business', itemId: 'i1', appId: 'a2' },
  { id: 'n2', userId: 'u4', type: 'decision', text: '林小满 同意了你的申请：《宿舍台灯 三档调光 护眼》×1。去和卖家约个面交时间吧', createdAt: now - HOUR, read: false, link: 'orders', itemId: 'i2', orderId: 'o1' },
  { id: 'n3', userId: 'u1', type: 'chat', text: '周予安：我穿绿色外套，在二教正门口等。灯和充电线一起带过去。', createdAt: now - 41 * MIN, read: false, link: 'chat', orderId: 'o1', itemId: 'i2' },
  { id: 'n4', userId: 'u4', type: 'apply', text: '林小满 想买《无线降噪耳机 头戴式 续航 30h》×1：降噪效果怎么样？宿舍有人打电话能挡住吗？', createdAt: now - 40 * MIN, read: false, link: 'business', itemId: 'i7', appId: 'a4' },
  { id: 'n5', userId: 'u4', type: 'rate', text: '林小满 给了你 5 星评价：沟通很爽快，准时到', createdAt: now - 35 * MIN, read: false, link: 'orders', orderId: 'o1' },
  { id: 'n6', userId: 'u5', type: 'favorite', text: '有人收藏了你的《文具大礼包 全新 错题本 + 中性笔》', createdAt: now - 2 * DAY, read: true, link: 'business', itemId: 'i8' },
];

const logs = [
  { id: 'l8', at: now - 40 * MIN, type: 'apply', actor: 'linxm', text: '林小满 申请购买《无线降噪耳机 头戴式 续航 30h》×1' },
  { id: 'l7', at: now - 41 * MIN, type: 'chat', actor: 'linxm', text: '林小满 在《宿舍台灯 三档调光 护眼》里发了条私信' },
  { id: 'l6', at: now - HOUR, type: 'approve', actor: 'linxm', text: '林小满 同意了《宿舍台灯 三档调光 护眼》×1，成交 ￥35.00' },
  { id: 'l5', at: now - 100 * MIN, type: 'apply', actor: 'suqing', text: '苏晴 申请购买《87 键机械键盘 青轴 白色背光》×1' },
  { id: 'l4', at: now - 2 * HOUR, type: 'apply', actor: 'zhouya', text: '周予安 申请购买《宿舍台灯 三档调光 护眼》×1' },
  { id: 'l3', at: now - 3 * HOUR, type: 'publish', actor: 'linxm', text: '林小满 发布了《87 键机械键盘 青轴 白色背光》￥168' },
  { id: 'l2', at: now - 5 * HOUR, type: 'publish', actor: 'zhouya', text: '周予安 发布了《无线降噪耳机 头戴式 续航 30h》￥260' },
  { id: 'l1', at: now - 30 * DAY, type: 'register', actor: 'linxm', text: '林小满（@linxm）注册了账号' },
];

const db = {
  users,
  items,
  applications,
  orders,
  messages,
  notifications,
  favorites: [
    { userId: 'u4', itemId: 'i1', createdAt: now - 2 * HOUR },
    { userId: 'u4', itemId: 'i6', createdAt: now - 20 * HOUR },
    { userId: 'u1', itemId: 'i7', createdAt: now - 30 * MIN },
  ],
  logs,
  sessions: {},
  settings: { apiKey: '', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  stats: { visits: 128, aiCalls: 0 },
  seq: { user: 5, item: 8, app: 4, order: 1, msg: 3, note: 6, log: 8 },
  categories: ['数码', '书籍', '服装', '文具', '生活', '运动', '乐器', '其他'],
};

fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1));
console.log('演示数据已生成：5 位同学 / 8 件闲置 / 1 笔成交');
console.log('可用账号：linxm · chenzx · suqing · zhouya · hejs，密码均为 123456');
