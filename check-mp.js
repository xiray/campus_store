const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'miniprogram');
let errors = 0;
function fail(msg) {
  errors += 1;
  console.log('FAIL ' + msg);
}

function walk(dir, ext, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, ext, out);
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

const wxmls = walk(ROOT, '.wxml', []);

// 组件标签从 app.json / 页面 json 的 usingComponents 里取，新增组件不用改这里
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const customTags = new Set(Object.keys(app.usingComponents || {}));
for (const page of app.pages) {
  const jf = path.join(ROOT, page + '.json');
  if (!fs.existsSync(jf)) continue;
  try {
    const conf = JSON.parse(fs.readFileSync(jf, 'utf8'));
    Object.keys(conf.usingComponents || {}).forEach((name) => customTags.add(name));
  } catch (e) {
    fail(path.relative(ROOT, jf) + ' -> JSON 解析失败');
  }
}
const BUILTIN_TAGS = [
  'view', 'text', 'image', 'swiper', 'swiper-item', 'scroll-view', 'block', 'input', 'textarea',
  'button', 'switch', 'slider', 'navigator', 'icon', 'rich-text', 'label', 'checkbox', 'radio',
  'picker', 'picker-view', 'picker-view-column', 'form', 'progress', 'checkbox-group', 'radio-group',
  'video', 'audio', 'canvas', 'map', 'cover-view', 'cover-image', 'web-view', 'movable-area',
  'movable-view', 'open-data', 'ad', 'camera', 'live-player', 'live-pusher', 'official-account',
];
for (const file of wxmls) {
  const src = fs.readFileSync(file, 'utf8');
  const jsFile = file.replace(/\.wxml$/, '.js');
  const js = fs.existsSync(jsFile) ? fs.readFileSync(jsFile, 'utf8') : '';
  const rel = path.relative(ROOT, file);

  // 事件处理函数存在性
  const handlers = new Set();
  const re = /\b(?:bind|catch)[:a-zA-Z]*="([A-Za-z_$][\w$]*)"/g;
  let m;
  while ((m = re.exec(src))) handlers.add(m[1]);
  for (const h of handlers) {
    if (!new RegExp('\\b' + h + '\\s*[(:]').test(js)) {
      fail(rel + ' -> 未找到事件处理函数 ' + h);
    }
  }

  // 标签闭合检查
  const stack = [];
  const tagRe = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g;
  while ((m = tagRe.exec(src))) {
    const closing = m[1] === '/';
    const tag = m[2];
    const selfClose = m[4] === '/';
    if (closing) {
      const top = stack.pop();
      if (top !== tag) fail(rel + ' -> 标签闭合不匹配: </' + tag + '> 期望 </' + top + '>');
    } else if (!selfClose) {
      stack.push(tag);
    }
  }
  if (stack.length) fail(rel + ' -> 未闭合标签: ' + stack.join(', '));

  // 不支持的 HTML 标签
  const banned = ['div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'img', 'a', 'b', 'i', 'em'];
  const tagNames = new Set();
  const tagRe2 = /<([a-zA-Z][\w-]*)/g;
  while ((m = tagRe2.exec(src))) tagNames.add(m[1]);
  for (const t of tagNames) {
    if (banned.includes(t)) {
      fail(rel + ' -> 小程序不支持标签 <' + t + '>');
    } else if (!BUILTIN_TAGS.includes(t) && !customTags.has(t)) {
      fail(rel + ' -> 未知标签 <' + t + '>');
    }
  }
}

// 页面文件完整性 + 组件路径
for (const page of app.pages) {
  for (const ext of ['.js', '.json', '.wxml']) {
    const f = path.join(ROOT, page + ext);
    if (!fs.existsSync(f)) fail('缺少页面文件 ' + path.relative(ROOT, f));
  }
}
for (const [name, p] of Object.entries(app.usingComponents || {})) {
  const base = path.join(ROOT, p.replace(/^\//, ''));
  for (const ext of ['.js', '.json', '.wxml']) {
    if (!fs.existsSync(base + ext)) fail('组件 ' + name + ' 缺少文件 ' + base + ext);
  }
}

// 引用的 utils / 组件路径存在
for (const file of walk(ROOT, '.js', [])) {
  const src = fs.readFileSync(file, 'utf8');
  const re = /require\(['"](\.[^'"]+)['"]\)/g;
  let m;
  while ((m = re.exec(src))) {
    const target = path.resolve(path.dirname(file), m[1]);
    if (!fs.existsSync(target) && !fs.existsSync(target + '.js')) {
      fail(path.relative(ROOT, file) + ' -> require 路径不存在 ' + m[1]);
    }
  }
}

console.log(errors ? '共 ' + errors + ' 个问题' : 'WXML / 页面结构检查通过');
process.exit(errors ? 1 : 0);
