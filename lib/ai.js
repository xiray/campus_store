'use strict';
/* 商品内容安全规则 + AI 生成商品信息。 */
const store = require('./store');
const { HttpError, str } = require('./http');
const { pushLog } = require('./views');

const db = () => store.db;

const COND_DESC = {
  10: '全新未拆',
  9: '几乎全新',
  8: '成色很好，使用痕迹很少',
  7: '成色不错，有轻微使用痕迹',
  6: '有正常使用痕迹',
  5: '使用痕迹比较明显',
};

const COND_SHORT = { 10: '全新', 9: '几乎全新', 8: '九成新', 7: '七成新', 6: '六成新', 5: '五成新' };

const CATEGORY_PRICE = { 数码: 120, 书籍: 25, 服装: 45, 文具: 15, 生活: 30, 运动: 50, 乐器: 180, 其他: 20 };

/* 没配 Key / 模型没给分类时的兜底：按名称里的关键词猜一个分类
   顺序有讲究：先数码（笔记本/电脑），再书籍，避免“笔记本”被判成书 */
const CATEGORY_HINTS = [
  { cat: '数码', re: /(手机|平板|电脑|笔记本|相机|镜头|耳机|音箱|键盘|鼠标|显示器|充电|数据线|硬盘|U盘|路由器|switch|ipad|iphone|macbook|显卡|主机|游戏机|手表)/i },
  { cat: '书籍', re: /(书(?!包)|教材|课本|真题|试卷|小说|杂志|词典|四六级|考研|习题|漫画|地图)/ },
  { cat: '乐器', re: /(吉他|尤克里里|钢琴|电子琴|小提琴|口琴|架子鼓|长笛|萨克斯|二胡|古筝)/ },
  { cat: '运动', re: /(篮球|足球|排球|羽毛球|网球|乒乓球|球拍|跑步|健身|哑铃|瑜伽|滑板|自行车|单车|护具|泳镜|跳绳)/ },
  { cat: '服装', re: /(衣|裤|裙|鞋|外套|T恤|卫衣|帽|围巾|袜|背包|羽绒|球衣)/ },
  { cat: '文具', re: /(笔|本子|文件夹|订书机|胶带|尺子|计算器|笔袋|便利贴|荧光笔)/ },
  { cat: '生活', re: /(台灯|水杯|水壶|收纳|抱枕|床|被|风扇|衣架|锅|碗|雨伞|护肤)/ },
];

function guessCategory(text) {
  const source = String(text || '');
  if (!source) return '';
  for (let i = 0; i < CATEGORY_HINTS.length; i += 1) {
    if (CATEGORY_HINTS[i].re.test(source)) return CATEGORY_HINTS[i].cat;
  }
  return '';
}

/** 只返回分类列表里真实存在的分类，猜不到就是空串 */
function normalizeCategory(name, fallback) {
  const list = db().categories || [];
  const value = String(name || '').trim();
  if (!list.length) return value || fallback || '';
  const exact = list.find((c) => c === value);
  if (exact) return exact;
  if (value) {
    const fuzzy = list.find((c) => value.includes(c) || c.includes(value));
    if (fuzzy) return fuzzy;
  }
  return fallback && list.includes(fallback) ? fallback : '';
}

/* 校园集市只允许合规闲置。命中以下规则时不生成 AI 信息，也不允许发布。 */
const CONTENT_RULES = [
  { label: '代写、代考等学术作弊内容', re: /(代写|代考|替考|代上课|代签到|代刷课|代做作业|作业代写|论文代写|考试答案|四六级答案|作弊)/ },
  { label: '打架、约架或暴力内容', re: /(打架(?!子)|约架|斗殴|群架|打人|砍人|寻衅|伤人|威胁|恐吓|暴力)/ },
  {
    label: '枪支、仿真枪或枪械模型',
    re: /(仿真枪|玩具枪|模型枪|枪模|枪械|枪支|枪枝|枪托|枪管|水弹枪|软弹枪|气枪|BB枪|BB弹|钢珠枪|彩弹枪|火药枪|道具枪|信号枪|发令枪|手枪(?!钻)|步枪|机枪|冲锋枪|狙击枪|霰弹枪|卡宾枪|散弹枪|左轮手枪|左轮枪|(?:AK-?47|M4A1|M416|AR-?15|98K|AWM|M16|MP5|UZI|巴雷特|格洛克|沙漠之鹰|加特林)\s*(?:模型|玩具|仿真|水弹))/i,
  },
  { label: '管制刀具或危险器械', re: /(管制刀具|甩棍|电击器|电击棒|防狼喷雾|弓弩|匕首|开山刀|弹簧刀)/ },
  // 麻将凉席/麻将枕是普通生活用品，不算赌具
  { label: '赌博物品或赌具', re: /(扑克牌|扑克|纸牌(?!屋)|麻将(?!凉?席|枕|垫)|牌九|骰子|色子|筹码|赌具|赌博|赌场|赌局|老虎机|捕鱼机|百家乐|炸金花|轮盘赌|赌球|赌马|博彩|彩票|六合彩|时时彩)/ },
  { label: '现金、纸币或外币交易', re: /(现金|现钞|纸币|钞票|百元钞|连号钞|人民币|外币|换汇|结汇|购汇|外汇兑换|港币|美元|欧元|日元|英镑|韩元|泰铢|卢布)/ },
  { label: '违禁品或违法交易', re: /(毒品|大麻|冰毒|违禁药|迷药|催情|假证|办证|假身份证|银行卡|手机卡(?!槽)|电话卡)/ },
  { label: '色情或低俗内容', re: /(色情|裸聊|约炮|卖淫|嫖娼|成人视频)/ },
];

function blockedHit(text) {
  const source = String(text || '');
  if (!source) return '';
  for (let i = 0; i < CONTENT_RULES.length; i += 1) {
    if (CONTENT_RULES[i].re.test(source)) return CONTENT_RULES[i].label;
  }
  return '';
}

function blockedResult(label) {
  const reason = label || '违规内容';
  return {
    ok: false,
    reason: 'blocked',
    blocked: true,
    error: `这个内容不能发布：${reason}。请换成合规的校园闲置。`,
    title: '',
    price: null,
    description: '',
    category: '',
  };
}

function assertListingAllowed(title, description) {
  const hit = blockedHit(`${title || ''} ${description || ''}`);
  if (hit) throw new HttpError(400, `这个内容不能发布：${hit}。请换成合规的校园闲置。`);
}

/** AI 不可用时的兜底：给出一份简短、只讲商品本身的名称/价格/分类/描述 */
function fallbackListing(title, category, condition) {
  const c = Math.max(5, Math.min(10, Number(condition) || 8));
  const guessed = guessCategory(title);
  const picked = category && category !== '其他' ? category : guessed || category || '其他';
  const cat = normalizeCategory(picked, '其他') || '其他';
  const name = (title && String(title).trim()) || `${COND_SHORT[c]}${cat}闲置`;
  const base = CATEGORY_PRICE[cat] || 20;
  const price = Math.max(1, Math.round(base * (0.55 + c * 0.045)));
  const description = `${name}，成色 ${c}/10，${COND_DESC[c]}。实物如图，细节以照片为准。`;
  return { title: str(name, 60), price, description: str(description, 300), category: cat };
}

function parseModelJSON(text) {
  const cleaned = String(text || '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch (e) {
    return null;
  }
}

function trimDescription(text, max) {
  const value = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const end = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf('.'));
  return (end >= 30 ? cut.slice(0, end + 1) : cut) + (end >= 30 ? '' : '…');
}

function listingFromModel(text, fallback) {
  const obj = parseModelJSON(text);
  if (!obj) {
    // 模型没按 JSON 返回时，至少把文本当描述用
    const description = trimDescription(text, 90);
    return Object.assign({}, fallback, description ? { description } : {});
  }
  const title = str(obj.title, 30) || fallback.title;
  const priceNum = Number(obj.price);
  const price =
    Number.isFinite(priceNum) && priceNum > 0 && priceNum <= 99999
      ? Number(priceNum.toFixed(2))
      : fallback.price;
  const description = trimDescription(obj.description, 90) || fallback.description;
  // 模型没给分类时，用生成的标题再猜一次
  const category =
    normalizeCategory(obj.category, '') ||
    normalizeCategory(guessCategory(title), '') ||
    fallback.category;
  return { title, price, description, category };
}

async function aiDescribe({ image, title, category, condition }) {
  // 生成前先检查卖家已填写的名称和分类，避免违规关键词借 AI 洗白
  const inputHit = blockedHit(`${title || ''} ${category || ''}`);
  if (inputHit) return blockedResult(inputHit);
  const s = db().settings;
  const fallback = fallbackListing(title, category, condition);
  if (!s.apiKey) return Object.assign({ ok: false, reason: 'unconfigured' }, fallback);

  const base = String(s.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
  const categories = (db().categories || []).filter(Boolean);
  const categoryList = categories.length ? categories.join('、') : '数码、书籍、服装、文具、生活、运动、乐器、其他';
  const prompt = [
    '你是校园二手平台的商品信息助手。看这张商品照片，直接输出一个 JSON 对象，不要输出任何其他文字。',
    'JSON 格式：{"title":"商品名称","price":价格数字,"description":"商品描述","category":"商品分类"}',
    title ? `卖家提供的名称（可参考）：${title}。` : '',
    category && category !== '其他' ? `卖家当前选的分类是「${category}」，如果照片明显更像别的分类就改。` : '',
    `分类：必须从【${categoryList}】里选一个最贴合的，原样输出分类名，不要新造分类。`,
    condition ? `卖家标注的新旧程度：${condition}/10。` : '',
    '标题：8~20 个字，写清品类；能看清品牌或型号就带上，看不清就不要猜。不要写“出”“便宜”“同学”这类词。',
    '价格：参考校园二手行情，用人民币数字，只写数字（整数或一位小数），不要带￥。',
    '描述：40~60 字，1~2 句话，只描述商品本身：是什么、成色、外观或功能上能看到的细节。',
    '不要复述“卖家标注 / 新旧程度 x/10”这类后台信息，不要写“图片中 / 照片里”，不要写使用建议或推荐语，不要面交、验货、催单、营销话术，不要 emoji，不要分点，不要编造。',
    '如果照片里没有可识别的商品，直接按分类和成色写通用描述，不要说明图片看不清、纯色背景或无法识别。',
    '内容安全：禁止学术作弊、暴力、危险器械、枪支或枪械模型（含玩具枪、水弹枪）、赌博物品或赌具（如扑克牌、麻将、骰子、筹码）、现金或外币、违禁品、色情低俗内容。只有照片或卖家填写的信息明确属于这些内容时才输出 {"blocked":true,"reason":"学术作弊/暴力/危险器械/枪支或枪械模型/赌博物品或赌具/现金或外币/违禁品/色情"}；如果只是画面模糊、看不清或无法判断，不要 blocked，按可见部分正常输出。',
  ]
    .filter(Boolean)
    .join('\n');

  const body = {
    model: s.model || 'deepseek-chat',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ],
    max_tokens: 240,
    temperature: 0.3,
  };

  try {
    const r = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    const payload = await r.json().catch(() => null);
    if (!r.ok) throw new Error((payload && payload.error && payload.error.message) || 'HTTP ' + r.status);
    const text = ((payload && payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content) || '').trim();
    if (!text) throw new Error('模型返回了空内容');
    const parsed = parseModelJSON(text);
    if (parsed && parsed.blocked) {
      // 模型拒绝生成时用安全模板兜底，不用 blocked 硬拦：避免把模糊/特写照片误判成违规
      return Object.assign(
        { ok: false, reason: 'unclear', error: '图片不容易识别，已用模板生成，请自行修改' },
        fallback
      );
    }
    const listing = listingFromModel(text, fallback);
    const unclear =
      /(无法辨识|无法识别|看不出|图片为|照片为|纯色背景|没有商品|无法判断)/.test(listing.description) ||
      ['商品', '闲置物品', '物品'].indexOf(listing.title) >= 0;
    if (unclear) {
      return Object.assign(
        { ok: false, reason: 'unclear', error: '图片不容易识别，已用模板生成，请自行修改' },
        fallback
      );
    }
    const outputHit = blockedHit(`${listing.title} ${listing.description}`);
    if (outputHit) return blockedResult(outputHit);
    db().stats.aiCalls = (db().stats.aiCalls || 0) + 1;
    store.save();
    pushLog('ai', 'system', `AI 生成商品名称/价格/描述（${s.model || 'deepseek-chat'}）`);
    return Object.assign({ ok: true, model: s.model }, listing);
  } catch (e) {
    return Object.assign({ ok: false, reason: 'error', error: e.message }, fallback);
  }
}

module.exports = {
  blockedHit,
  assertListingAllowed,
  aiDescribe,
};
