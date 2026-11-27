export const CATEGORIES = [
  "书本教材",
  "文具用品",
  "电子数码",
  "生活用品",
  "服装鞋帽",
  "运动器材",
  "其他",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CARBON_FACTORS: Record<string, number> = {
  电子数码: 15,
  服装鞋帽: 6,
  运动器材: 4,
  生活用品: 3,
  书本教材: 2.5,
  其他: 2,
  文具用品: 0.5,
};

export type AiSuggestion = {
  title: string;
  category: string;
  price: number;
  condition: number;
  description: string;
};
