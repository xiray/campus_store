import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getOrderRow } from "@/lib/orders";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const orderId = Number((await ctx.params).id);
  const row = getOrderRow(orderId);
  if (!row) return fail("申请不存在", 404);
  if (row.buyer_id !== user.id && row.seller_id !== user.id) return fail("无权参与该对话", 403);

  const body = await readJson<{ content?: string }>(request);
  const content = String(body.content ?? "").trim();
  if (!content) return fail("消息不能为空");
  if (content.length > 300) return fail("消息不能超过 300 字");

  const db = getDb();
  const now = new Date().toISOString();
  const result = db
    .prepare(
      "INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, ?, ?, ?, 'chat', ?)",
    )
    .run(row.product_id, orderId, user.id, content, now);
  if (user.id === row.buyer_id) {
    db.prepare("UPDATE orders SET buyer_seen_at = ?, updated_at = ? WHERE id = ?").run(now, now, orderId);
  } else {
    db.prepare("UPDATE orders SET seller_seen_at = ?, updated_at = ? WHERE id = ?").run(now, now, orderId);
  }
  logAction(user, "发送私聊", `在订单 #${orderId} 中发送了一条消息`);

  return ok({
    message: {
      id: Number(result.lastInsertRowid),
      content,
      kind: "chat" as const,
      createdAt: now,
      user: { id: user.id, username: user.username },
    },
  });
}
