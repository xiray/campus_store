import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getUserReputation } from "@/lib/reputation-store";

type Body = { toUserId?: number | string; type?: string };

export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const body = await readJson<Body>(request);
  const toUserId = Number(body.toUserId);
  const type = body.type;

  if (!Number.isFinite(toUserId)) return fail("评价对象不存在");
  if (toUserId === user.id) return fail("不能给自己评价");
  if (type !== "smile" && type !== "frown") return fail("请选择笑脸或哭脸");

  const db = getDb();
  const target = db.prepare("SELECT username FROM users WHERE id = ?").get(toUserId) as
    | { username: string }
    | undefined;
  if (!target) return fail("评价对象不存在", 404);

  const exists = db
    .prepare("SELECT id FROM reviews WHERE from_user_id = ? AND to_user_id = ?")
    .get(user.id, toUserId);
  if (exists) return fail("你已经评价过这位同学了，评价不能修改");

  db.prepare("INSERT INTO reviews(from_user_id, to_user_id, type, created_at) VALUES (?, ?, ?, ?)").run(
    user.id,
    toUserId,
    type,
    new Date().toISOString(),
  );
  logAction(
    user,
    type === "smile" ? "好评" : "差评",
    `${type === "smile" ? "给" : "对"} ${target.username} ${type === "smile" ? "点了笑脸" : "点了哭脸"}`,
  );
  return ok({ reputation: getUserReputation(toUserId) });
}
