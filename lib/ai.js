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

/* 校园集市只允许合规闲置。命中以下规则时不生成 AI 信息，也不允许发布。 */
const CONTENT_RULES = [
  { label: '代写、代考等学术作弊内容', re: /(代写|代考|替考|代上课|代签到|代刷课|代做作业|作业代写|论文代写|考试答案|四六级答案|作弊)/ },
  { label: '打架、约架或暴力内容', re: /(打架(?!子)|约架|斗殴|群架|打人|砍人|寻衅|伤人|威胁|恐吓|暴力)/ },
  { label: '管制刀具或危险器械', re: /(管制刀具|甩棍|电击器|电击棒|防狼喷雾|仿真枪|弓弩|匕首|开山刀|弹簧刀)/ },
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
  };
}

function assertListingAllowed(title, description) {
  const hit = blockedHit(`${title || ''} ${description || ''}`);
  if (hit) throw new HttpError(400, `这个内容不能发布：${hit}。请换成合规的校园闲置。`);
}

/** AI 不可用时的兜底：给出一份简短、只讲商品本身的名称/价格/描述 */
function fallbackListing(title, category, condition) {
  const c = Math.max(5, Math.min(10, Number(condition) || 8));
  const cat = category || '其他';
  const name = (title && String(title).trim()) || `${COND_SHORT[c]}${cat}闲置`;
  const base = CATEGORY_PRICE[cat] || 20;
  const price = Math.max(1, Math.round(base * (0.55 + c * 0.045)));
  const description = `${name}，成色 ${c}/10，${COND_DESC[c]}。实物如图，细节以照片为准。`;
  return { title: str(name, 60), price, description: str(description, 300) };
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
  return { title, price, description };
}

async function aiDescribe({ image, title, category, condition }) {
  // 生成前先检查卖家已填写的名称和分类，避免违规关键词借 AI 洗白
  const inputHit = blockedHit(`${title || ''} ${category || ''}`);
  if (inputHit) return blockedResult(inputHit);
  const s = db().settings;
  const fallback = fallbackListing(title, category, condition);
  if (!s.apiKey) return Object.assign({ ok: false, reason: 'unconfigured' }, fallback);

  const base = String(s.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
  const prompt = [
    '你是校园二手平台「拾集」的商品信息助手。看这张商品照片，直接输出一个 JSON 对象，不要输出任何其他文字。',
    'JSON 格式：{"title":"商品名称","price":价格数字,"description":"商品描述"}',
    title ? `卖家提供的名称（可参考）：${title}。` : '',
    category ? `分类：${category}。` : '',
    condition ? `卖家标注的新旧程度：${condition}/10。` : '',
    '标题：8~20 个字，写清品类；能看清品牌或型号就带上，看不清就不要猜。不要写“出”“便宜”“同学”这类词。',
    '价格：参考校园二手行情，用人民币数字，只写数字（整数或一位小数），不要带￥。',
    '描述：40~60 字，1~2 句话，只描述商品本身：是什么、成色、外观或功能上能看到的细节。',
    '不要复述“卖家标注 / 新旧程度 x/10”这类后台信息，不要写“图片中 / 照片里”，不要写使用建议或推荐语，不要面交、验货、催单、营销话术，不要 emoji，不要分点，不要编造。',
    '如果照片里没有可识别的商品，直接按分类和成色写通用描述，不要说明图片看不清、纯色背景或无法识别。',
    '内容安全：只有明确是上述违规内容时才输出 {"blocked":true,"reason":"学术作弊/暴力/危险器械/违禁品/色情"}；如果只是画面模糊、看不清或无法判断，不要 blocked，按可见部分正常输出。',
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
