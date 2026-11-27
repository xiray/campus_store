import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getOrderRow, toOrderDTO } from "@/lib/orders";
import { getSessionUser } from "@/lib/auth";
import type { ChatMessageDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const orderId = Number((await ctx.params).id);
  const row = getOrderRow(orderId);
  if (!row) return fail("申请不存在", 404);
  if (row.buyer_id !== user.id && row.seller_id !== user.id) return fail("无权查看该申请", 403);

  const messages = (
    getDb()
      .prepare(
        `SELECT m.id, m.content, m.kind, m.created_at, m.user_id, u.username
         FROM messages m LEFT JOIN users u ON u.id = m.user_id
         WHERE m.order_id = ? ORDER BY m.created_at ASC LIMIT 300`,
      )
      .all(orderId) as unknown as Array<{
      id: number;
      content: string;
      kind: "chat" | "system";
      created_at: string;
      user_id: number;
      username: string | null;
    }>
  ).map<ChatMessageDTO>((m) => ({
    id: m.id,
    content: m.content,
    kind: m.kind,
    createdAt: m.created_at,
    user: m.username ? { id: m.user_id, username: m.username } : null,
  }));

  return ok({ order: toOrderDTO(row, user.id), messages });
}

type Body = { action?: string; deductQuantity?: number | string };

export async function PATCH(request: Request, ctx: Ctx) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const orderId = Number((await ctx.params).id);
  const row = getOrderRow(orderId);
  if (!row) return fail("申请不存在", 404);
  if (row.seller_id !== user.id) return fail("只有卖家可以处理申请", 403);
  if (row.status !== "pending") return fail("该申请已处理过了");

  const body = await readJson<Body>(request);
  const action = body.action;
  const db = getDb();
  const now = new Date().toISOString();
  const product = db
    .prepare("SELECT id, title, quantity, status, deleted FROM products WHERE id = ?")
    .get(row.product_id) as
    | { id: number; title: string; quantity: number; status: string; deleted: number }
    | undefined;

  if (!product || product.deleted === 1) return fail("商品已被删除，无法处理该申请");
  if (product.status !== "on_sale" || product.quantity < 1) return fail("商品已售罄，无法同意该申请");

  if (action === "reject") {
    db.prepare(
      "UPDATE orders SET status = 'rejected', seller_seen_at = ?, updated_at = ? WHERE id = ?",
    ).run(now, now, orderId);
    db.prepare(
      "INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, ?, ?, ?, 'system', ?)",
    ).run(product.id, orderId, user.id, "卖家拒绝了本次申请，你可以调整数量后重新申请。", now);
    logAction(user, "拒绝申请", `拒绝了一笔「${product.title}」的购买申请`);
    const updated = getOrderRow(orderId)!;
    return ok({ order: toOrderDTO(updated, user.id) });
  }

  if (action !== "approve") return fail("未知的操作");

  const requested = body.deductQuantity === undefined ? row.quantity : Number(body.deductQuantity);
  if (!Number.isInteger(requested) || requested < 1) return fail("扣减库存数量至少为 1");
  if (requested > row.quantity) return fail(`扣减数量不能超过申请数量（${row.quantity}）`);
  if (requested > product.quantity) return fail(`扣减数量不能超过当前库存（${product.quantity}）`);

  const pickupCode = String(Math.floor(1000 + Math.random() * 9000));
  const remaining = product.quantity - requested;

  db.exec("BEGIN");
  try {
    db.prepare(
      "UPDATE orders SET status = 'approved', deduct_quantity = ?, pickup_code = ?, buyer_viewed = 0, seller_seen_at = ?, updated_at = ? WHERE id = ?",
    ).run(requested, pickupCode, now, now, orderId);
    db.prepare("UPDATE products SET quantity = ?, status = ?, updated_at = ? WHERE id = ?").run(
      remaining,
      remaining === 0 ? "sold" : "on_sale",
      now,
      product.id,
    );
    db.prepare(
      "INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, ?, ?, ?, 'system', ?)",
    ).run(
      product.id,
      orderId,
      user.id,
      `卖家已同意申请，成交 ${requested} 件，取货密码 ${pickupCode}。`,
      now,
    );

    if (remaining === 0) {
      const others = db
        .prepare("SELECT id FROM orders WHERE product_id = ? AND status = 'pending' AND id != ?")
        .all(product.id, orderId) as unknown as Array<{ id: number }>;
      for (const other of others) {
        db.prepare(
          "UPDATE orders SET status = 'rejected', updated_at = ? WHERE id = ?",
        ).run(now, other.id);
        db.prepare(
          "INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, ?, ?, ?, 'system', ?)",
        ).run(product.id, other.id, user.id, "商品已售罄，本次申请自动关闭。", now);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return fail(error instanceof Error ? error.message : "处理申请失败");
  }

  logAction(user, "同意申请", `同意了一笔「${product.title}」的购买申请，成交 ${requested} 件`);
  const updated = getOrderRow(orderId)!;
  return ok({
    order: toOrderDTO(updated, user.id),
    pickupCode,
    productQuantity: remaining,
    productStatus: remaining === 0 ? "sold" : "on_sale",
  });
}
