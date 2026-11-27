import { getDb } from "@/lib/db";

export function getSetting(key: string): string {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? "";
}

export function setSetting(key: string, value: string): void {
  getDb()
    .prepare(
      "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, value);
}

export type DeepseekConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

export function getDeepseekConfig(): DeepseekConfig {
  return {
    apiKey: getSetting("deepseek_api_key").trim(),
    baseUrl: (getSetting("deepseek_base_url") || "https://api.deepseek.com").trim().replace(/\/+$/, ""),
    model: (getSetting("deepseek_model") || "deepseek-chat").trim(),
  };
}

export function maskKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "••••••";
  return `${key.slice(0, 3)}••••••${key.slice(-4)}`;
}

export function getDeepseekPublic() {
  const cfg = getDeepseekConfig();
  return {
    configured: Boolean(cfg.apiKey),
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    keyMasked: maskKey(cfg.apiKey),
  };
}
