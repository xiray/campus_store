import { NextResponse } from "next/server";
import { getSessionUser, type SessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, ...data }, init);
}

export function fail(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error: message, ...(extra ?? {}) }, { status });
}

export async function requireUser(): Promise<
  { user: SessionUser; response?: undefined } | { user?: undefined; response: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) return { response: fail("请先登录", 401) };
  return { user };
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

export function logAction(user: SessionUser | null, action: string, detail = "") {
  try {
    getDb()
      .prepare(
        "INSERT INTO operation_logs(user_id, username, action, detail, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(user?.id ?? null, user?.username ?? "访客", action, detail, new Date().toISOString());
  } catch {
    // 日志失败不影响业务
  }
}

export function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
