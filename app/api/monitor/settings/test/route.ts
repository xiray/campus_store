import { fail, ok, requireUser } from "@/lib/api";
import { DeepseekError, testDeepseek } from "@/lib/deepseek";
import { logAction } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST() {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  try {
    const result = await testDeepseek();
    logAction(auth.user, "测试 AI 连接", `DeepSeek 连通性正常，耗时 ${result.latencyMs}ms`);
    return ok(result);
  } catch (error) {
    if (error instanceof DeepseekError) {
      return fail(error.message, error.code === "no_key" ? 400 : 502, { code: error.code });
    }
    return fail("测试失败，请检查网络与配置", 500);
  }
}
