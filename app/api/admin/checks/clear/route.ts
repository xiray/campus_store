import { fail, logAction, ok, readJson } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { clearChecks } from "@/lib/monitor";
import { getSetting } from "@/lib/settings";

export async function POST(request: Request) {
  const body = await readJson<{ password?: string }>(request);
  const expected = getSetting("easter_egg_password") || "sasu2026";
  if (String(body.password ?? "") !== expected) return fail("密码不正确", 403);
  const count = clearChecks();
  const user = await getSessionUser();
  logAction(user, "清除检查历史", `清除了 ${count} 条监控检查记录`);
  return ok({ cleared: count });
}
