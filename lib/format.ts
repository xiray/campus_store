export const CATEGORY_META: Record<string, { icon: string; from: string; to: string }> = {
  书本教材: { icon: "📚", from: "#f59e0b", to: "#f97316" },
  文具用品: { icon: "✏️", from: "#38bdf8", to: "#2563eb" },
  电子数码: { icon: "💻", from: "#818cf8", to: "#6d28d9" },
  生活用品: { icon: "🧺", from: "#34d399", to: "#0d9488" },
  服装鞋帽: { icon: "🧥", from: "#fb7185", to: "#db2777" },
  运动器材: { icon: "🏀", from: "#fbbf24", to: "#ea580c" },
  其他: { icon: "📦", from: "#94a3b8", to: "#475569" },
};

export function categoryMeta(category: string) {
  return CATEGORY_META[category] ?? CATEGORY_META["其他"];
}

export function money(value: number): string {
  if (value === 0) return "免费";
  return `¥${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function shortTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return "";
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 30 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return formatTime(iso).slice(0, 10);
}

export function carbon(value: number): string {
  return `${value.toFixed(1)} kg`;
}

export function conditionLabel(value: number): string {
  if (value >= 95) return "95 新";
  if (value >= 90) return "9 成新";
  if (value >= 80) return "8 成新";
  if (value >= 70) return "7 成新";
  if (value >= 60) return "6 成新";
  return "5 成新";
}

export function conditionQuick(value: number): string {
  if (value >= 95) return "95新";
  if (value >= 80) return "8成新";
  return "6成新";
}
