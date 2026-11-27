import { fail, logAction, ok, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { clearChecks } from "@/lib/monitor";
import { getSetting } from "@/lib/settings";

export async function POST(request: Request) {
  const body = await readJson<{ password?: string }>(request);
  const expected = getSetting("admin_password") || "123";
  if (String(body.password ?? "") !== expected) return fail("管理员密码不正确", 403);

  const db = getDb();
  db.exec("BEGIN");
  try {
    for (const table of ["messages", "orders", "reviews", "products", "users", "operation_logs"]) {
      db.exec(`DELETE FROM ${table}`);
    }
    db.exec("UPDATE sqlite_sequence SET seq = 0");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return fail(error instanceof Error ? error.message : "清空数据失败", 500);
  }
  clearChecks();
  const user = await getSessionUser();
  logAction(user, "清空数据", "管理员清空了全部业务数据");
  return ok({ cleared: true });
}
