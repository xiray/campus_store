import { NextResponse } from "next/server";
import { fail, logAction, ok, readJson } from "@/lib/api";
import { createSessionToken, sessionCookie } from "@/lib/auth";
import { getDb, hashPassword } from "@/lib/db";

type Body = {
  username?: string;
  className?: string;
  password?: string;
  confirm?: string;
};

export async function POST(request: Request) {
  const body = await readJson<Body>(request);
  const username = (body.username ?? "").trim();
  const className = (body.className ?? "").trim();
  const password = body.password ?? "";
  const confirm = body.confirm ?? "";

  if (username.length < 2) return fail("用户名至少 2 个字符");
  if (username.length > 20) return fail("用户名不能超过 20 个字符");
  if (!className) return fail("请填写班级");
  if (className.length > 20) return fail("班级名称过长");
  if (password.length < 3) return fail("密码至少 3 位");
  if (password !== confirm) return fail("两次输入的密码不一致");

  const db = getDb();
  const exists = db.prepare("SELECT id FROM users WHERE username = ?").get(username);
  if (exists) return fail("该用户名已被注册，换一个试试");

  const now = new Date().toISOString();
  const result = db
    .prepare("INSERT INTO users(username, class_name, password_hash, created_at) VALUES (?, ?, ?, ?)")
    .run(username, className, hashPassword(password), now);
  const id = Number(result.lastInsertRowid);
  const user = { id, username, className, createdAt: now };
  logAction(user, "注册账号", `${username}（${className}）加入了校园旧物回收市场`);

  const token = createSessionToken(id, true);
  const res = NextResponse.json({ ok: true, user });
  res.cookies.set(sessionCookie(token, true));
  return res;
}
