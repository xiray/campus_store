import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";

export const SESSION_COOKIE = "campus_session";
const KEEP_DAYS = 30;
const SHORT_HOURS = 12;

export type SessionUser = {
  id: number;
  username: string;
  className: string;
  createdAt: string;
};

function secret(): string {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'session_secret'").get() as
    | { value: string }
    | undefined;
  return row?.value ?? "campus-store-dev-secret";
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function createSessionToken(userId: number, keep: boolean): string {
  const maxAge = keep ? KEEP_DAYS * 86400 : SHORT_HOURS * 3600;
  const body = Buffer.from(
    JSON.stringify({ uid: userId, exp: Math.floor(Date.now() / 1000) + maxAge, keep }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readSessionToken(token: string | undefined): number | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      uid?: number;
      exp?: number;
    };
    if (!data.uid || !data.exp || data.exp * 1000 < Date.now()) return null;
    return data.uid;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const uid = readSessionToken(jar.get(SESSION_COOKIE)?.value);
  if (!uid) return null;
  const row = getDb()
    .prepare("SELECT id, username, class_name, created_at FROM users WHERE id = ?")
    .get(uid) as { id: number; username: string; class_name: string; created_at: string } | undefined;
  if (!row) return null;
  return { id: row.id, username: row.username, className: row.class_name, createdAt: row.created_at };
}

export function sessionCookie(token: string, keep: boolean) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: keep ? KEEP_DAYS * 86400 : SHORT_HOURS * 3600,
  };
}

export function clearCookie() {
  return {
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };
}
