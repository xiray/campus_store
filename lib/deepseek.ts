import { getDeepseekConfig } from "@/lib/settings";
import { CATEGORIES, type AiSuggestion } from "@/lib/constants";

export class DeepseekError extends Error {
  code: string;
  constructor(message: string, code = "deepseek_error") {
    super(message);
    this.code = code;
  }
}

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

function endpoint(baseUrl: string): string {
  if (/\/chat\/completions$/.test(baseUrl)) return baseUrl;
  if (/\/v1$/.test(baseUrl)) return `${baseUrl}/chat/completions`;
  return `${baseUrl}/chat/completions`;
}

export async function deepseekChat(
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number; json?: boolean; signal?: AbortSignal } = {},
): Promise<string> {
  const cfg = getDeepseekConfig();
  if (!cfg.apiKey) {
    throw new DeepseekError("尚未在监控面板配置 DeepSeek API Key", "no_key");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort);

  try {
    const res = await fetch(endpoint(cfg.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || "deepseek-chat",
        messages,
        temperature: options.temperature ?? 0.4,
        max_tokens: options.maxTokens ?? 800,
        stream: false,
        ...(options.json ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 300);
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        detail = parsed.error?.message ?? detail;
      } catch {
        // ignore
      }
      throw new DeepseekError(`DeepSeek 接口返回 ${res.status}：${detail}`, "http_error");
    }
    const data = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new DeepseekError("DeepSeek 返回内容为空", "empty_response");
    return content;
  } catch (error) {
    if (error instanceof DeepseekError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new DeepseekError("DeepSeek 请求超时（30 秒）", "timeout");
    }
    throw new DeepseekError(
      `连接 DeepSeek 失败：${error instanceof Error ? error.message : String(error)}`,
      "network",
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

export type ImageInsight = {
  fileName: string;
  width?: number;
  height?: number;
  dominantColor?: string;
  hint?: string;
};

export type { AiSuggestion };

export async function recognizeProduct(insight: ImageInsight): Promise<AiSuggestion> {
  const system = [
    "你是校园二手交易平台的商品录入助手。",
    "平台面向校内学生，商品类别固定为：" + CATEGORIES.join("、") + "。",
    "根据图片文件名、尺寸、主色调和用户的补充说明，推断这是什么闲置物品。",
    "只输出一个 JSON 对象，字段：title（不超过 20 字）、category（必须是上述类别之一）、price（人民币整数）、condition（50-100 的整数）、description（不超过 80 字，口语化、真实）。",
    "不能确定的字段给出合理的校园常见物品猜测，不要输出任何解释。",
  ].join("\n");

  const userContent = JSON.stringify(
    {
      文件名: insight.fileName,
      图片尺寸: insight.width && insight.height ? `${insight.width}x${insight.height}` : "未知",
      画面主色调: insight.dominantColor || "未知",
      用户补充: insight.hint || "无",
    },
    null,
    2,
  );

  const content = await deepseekChat(
    [
      { role: "system", content: system },
      { role: "user", content: userContent },
    ],
    { temperature: 0.3, maxTokens: 400, json: true },
  );

  let raw: Partial<AiSuggestion> = {};
  try {
    raw = JSON.parse(content) as Partial<AiSuggestion>;
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        raw = JSON.parse(match[0]) as Partial<AiSuggestion>;
      } catch {
        throw new DeepseekError("AI 返回内容无法解析，请手动填写", "parse_error");
      }
    } else {
      throw new DeepseekError("AI 返回内容无法解析，请手动填写", "parse_error");
    }
  }

  const category = CATEGORIES.includes(raw.category as (typeof CATEGORIES)[number])
    ? (raw.category as string)
    : "其他";
  const price = Number.isFinite(Number(raw.price)) ? Math.max(0, Math.round(Number(raw.price))) : 20;
  const condition = Number.isFinite(Number(raw.condition))
    ? Math.max(50, Math.min(100, Math.round(Number(raw.condition))))
    : 90;
  return {
    title: String(raw.title || "闲置物品").slice(0, 20),
    category,
    price,
    condition,
    description: String(raw.description || "").slice(0, 80),
  };
}

export async function testDeepseek(): Promise<{ latencyMs: number; model: string }> {
  const cfg = getDeepseekConfig();
  const started = Date.now();
  await deepseekChat(
    [
      { role: "system", content: "你是连通性测试助手，只回复 OK。" },
      { role: "user", content: "ping" },
    ],
    { temperature: 0, maxTokens: 8 },
  );
  return { latencyMs: Date.now() - started, model: cfg.model };
}
