import { NextResponse } from "next/server";
import { fail, logAction, ok, readJson } from "@/lib/api";
import { createSessionToken, sessionCookie } from "@/lib/auth";
import { getDb, verifyPassword } from "@/lib/db";
import { getUserReputation } from "@/lib/reputation-store";

type Body = { username?: string; password?: string; keep?: boolean };

export async function POST(request: Request) {
  const body = await readJson<Body>(request);
  const username = (body.username ?? "").trim();
  const password = body.password ?? "";
  const keep = Boolean(body.keep);

  if (!username || !password) return fail("请输入用户名和密码");

  const db = getDb();
  const row = db
    .prepare("SELECT id, username, class_name, password_hash, created_at FROM users WHERE username = ?")
    .get(username) as
    | { id: number; username: string; class_name: string; password_hash: string; created_at: string }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    return fail("用户名或密码不正确", 401);
  }

  const user = {
    id: row.id,
    username: row.username,
    className: row.class_name,
    createdAt: row.created_at,
  };
  logAction(user, "登录", `${username} 登录了平台`);
  const token = createSessionToken(row.id, keep);
  const res = NextResponse.json({ ok: true, user, reputation: getUserReputation(row.id) });
  res.cookies.set(sessionCookie(token, keep));
  return res;
}
