import { ok } from "@/lib/api";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const user = url.searchParams.get("user") ?? "";
  const action = url.searchParams.get("action") ?? "";
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 60, 1), 200);

  const db = getDb();
  const where: string[] = [];
  const args: string[] = [];
  if (user) {
    where.push("username = ?");
    args.push(user);
  }
  if (action) {
    where.push("action = ?");
    args.push(action);
  }
  const sqlWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const rows = db
    .prepare(`SELECT id, user_id, username, action, detail, created_at FROM operation_logs ${sqlWhere} ORDER BY id DESC LIMIT ?`)
    .all(...args, limit) as unknown as Array<{
    id: number;
    user_id: number | null;
    username: string;
    action: string;
    detail: string;
    created_at: string;
  }>;
  const total = (
    db.prepare(`SELECT COUNT(*) AS c FROM operation_logs ${sqlWhere}`).get(...args) as { c: number }
  ).c;
  const users = (
    db.prepare("SELECT DISTINCT username FROM operation_logs WHERE username IS NOT NULL ORDER BY username").all() as unknown as Array<{
      username: string;
    }>
  ).map((r) => r.username);
  const actions = (
    db.prepare("SELECT DISTINCT action FROM operation_logs ORDER BY action").all() as unknown as Array<{
      action: string;
    }>
  ).map((r) => r.action);

  return ok({
    logs: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      username: r.username,
      action: r.action,
      detail: r.detail,
      createdAt: r.created_at,
    })),
    total,
    users,
    actions,
  });
}
