import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDeepseekPublic, getSetting, setSetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  return ok({ deepseek: getDeepseekPublic() });
}

type Body = { apiKey?: string; baseUrl?: string; model?: string; clearKey?: boolean };

export async function PUT(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const body = await readJson<Body>(request);

  if (body.clearKey) {
    setSetting("deepseek_api_key", "");
  } else if (typeof body.apiKey === "string" && body.apiKey.trim()) {
    const key = body.apiKey.trim();
    if (key.length < 10) return fail("API Key 看起来不完整，请检查后重试");
    setSetting("deepseek_api_key", key);
  }

  if (typeof body.baseUrl === "string" && body.baseUrl.trim()) {
    const baseUrl = body.baseUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(baseUrl)) return fail("Base URL 需要以 http:// 或 https:// 开头");
    setSetting("deepseek_base_url", baseUrl);
  }
  if (typeof body.model === "string" && body.model.trim()) {
    const model = body.model.trim().slice(0, 60);
    if (!/^[a-zA-Z0-9._:-]+$/.test(model)) return fail("模型名称包含不支持的字符");
    setSetting("deepseek_model", model);
  }

  logAction(auth.user, "更新 AI 配置", `DeepSeek 模型：${getSetting("deepseek_model")}`);
  return ok({ deepseek: getDeepseekPublic() });
}
