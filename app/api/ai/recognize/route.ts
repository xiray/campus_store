import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { DeepseekError, recognizeProduct, type ImageInsight } from "@/lib/deepseek";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const body = await readJson<Partial<ImageInsight>>(request);
  const fileName = String(body.fileName ?? "").slice(0, 120);
  if (!fileName) return fail("缺少图片信息");

  try {
    const suggestion = await recognizeProduct({
      fileName,
      width: Number(body.width) || undefined,
      height: Number(body.height) || undefined,
      dominantColor: typeof body.dominantColor === "string" ? body.dominantColor.slice(0, 20) : undefined,
      hint: typeof body.hint === "string" ? body.hint.slice(0, 60) : undefined,
    });
    logAction(auth.user, "AI 识别", `识别图片「${fileName}」→ ${suggestion.title}`);
    return ok({ suggestion });
  } catch (error) {
    if (error instanceof DeepseekError) {
      return fail(error.message, error.code === "no_key" ? 400 : 502, { code: error.code });
    }
    return fail("AI 识别失败，请手动填写", 500);
  }
}
