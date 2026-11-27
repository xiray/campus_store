export type ReputationStats = {
  listed: number;
  sold: number;
  bought: number;
  smiles: number;
  frowns: number;
};

export type ReputationLevel = {
  key: "gold" | "excellent" | "good" | "normal";
  label: string;
  tone: string;
  icon: string;
};

/**
 * 信誉分规则（已调整）
 *
 * 原规则按“每发布一件 +5”线性累加，刷商品即可涨分；差评与好评同为 ±2，
 * 劣质交易几乎没有成本。新版改为“总量封顶 + 成交导向 + 差评加权”：
 *
 *   基础分                    60
 *   发布商品    每件 +2，最多 +10（前 5 件有效）
 *   卖出成交    每笔已同意订单 +8（卖家）
 *   买入成交    每笔已同意订单 +4（买家）
 *   收到笑脸    每个 +3
 *   收到哭脸    每个 -5（差评权重高于好评）
 *
 * 分数限制在 0–200，实时计算，不落库，避免分数漂移。
 */
export const REPUTATION_RULES = {
  base: 60,
  listingPerItem: 2,
  listingCap: 10,
  sold: 8,
  bought: 4,
  smile: 3,
  frown: -5,
  min: 0,
  max: 200,
} as const;

export const LEVELS: Array<{ min: number; level: ReputationLevel }> = [
  { min: 95, level: { key: "gold", label: "金牌", tone: "gold", icon: "👑" } },
  { min: 80, level: { key: "excellent", label: "优秀", tone: "excellent", icon: "🌟" } },
  { min: 65, level: { key: "good", label: "良好", tone: "good", icon: "🌱" } },
  { min: 0, level: { key: "normal", label: "普通", tone: "normal", icon: "⚪" } },
];

export function computeReputation(stats: ReputationStats): number {
  const r = REPUTATION_RULES;
  const raw =
    r.base +
    Math.min(r.listingCap, stats.listed * r.listingPerItem) +
    stats.sold * r.sold +
    stats.bought * r.bought +
    stats.smiles * r.smile +
    stats.frowns * r.frown;
  return Math.max(r.min, Math.min(r.max, raw));
}

export function levelOf(score: number): ReputationLevel {
  for (const item of LEVELS) {
    if (score >= item.min) return item.level;
  }
  return LEVELS[LEVELS.length - 1].level;
}

export function emptyStats(): ReputationStats {
  return { listed: 0, sold: 0, bought: 0, smiles: 0, frowns: 0 };
}

export function pointParts(stats: ReputationStats) {
  const r = REPUTATION_RULES;
  return {
    listing: Math.min(r.listingCap, stats.listed * r.listingPerItem),
    sold: stats.sold * r.sold,
    bought: stats.bought * r.bought,
    smile: stats.smiles * r.smile,
    frown: stats.frowns * r.frown,
  };
}
