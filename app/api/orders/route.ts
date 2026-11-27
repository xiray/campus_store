import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getProductRow } from "@/lib/products";
import { getOrders, pendingQuantity, toOrderDTO } from "@/lib/orders";
import { getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const scope = new URL(request.url).searchParams.get("scope") ?? "applications";

  let orders;
  if (scope === "purchases") {
    orders = getOrders("buyer_id = ? AND status = 'approved' AND buyer_viewed = 1", [user.id], user.id);
  } else if (scope === "sold") {
    orders = getOrders("seller_id = ? AND status = 'approved'", [user.id], user.id);
  } else if (scope === "incoming") {
    orders = getOrders("seller_id = ? AND status = 'pending'", [user.id], user.id);
  } else {
    orders = getOrders(
      "buyer_id = ? AND (status != 'approved' OR buyer_viewed = 0)",
      [user.id],
      user.id,
    );
  }
  const reviewedIds = (
    getDb()
      .prepare("SELECT to_user_id FROM reviews WHERE from_user_id = ?")
      .all(user.id) as unknown as Array<{ to_user_id: number }>
  ).map((row) => row.to_user_id);
  return ok({ orders, reviewedIds });
}

type Body = {
  productId?: number | string;
  quantity?: number | string;
  contact?: string;
  message?: string;
};

export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const body = await readJson<Body>(request);

  const productId = Number(body.productId);
  const quantity = Number(body.quantity ?? 1);
  const contact = String(body.contact ?? "").trim().slice(0, 60);
  const message = String(body.message ?? "").trim().slice(0, 200);

  if (!Number.isFinite(productId)) return fail("商品不存在");
  if (!Number.isInteger(quantity) || quantity < 1) return fail("购买数量至少为 1");
  if (!contact) return fail("请填写联系方式，方便卖家与你交接");
  if (message.length > 200) return fail("申请留言不能超过 200 字");

  const product = getProductRow(productId);
  if (!product || product.deleted === 1) return fail("商品不存在或已被删除", 404);
  if (product.status !== "on_sale" || product.quantity < 1) return fail("该商品已售出或已下架");
  if (product.seller_id === user.id) return fail("不能申请购买自己发布的商品");
  if (quantity > product.quantity) return fail(`库存不足，当前仅剩 ${product.quantity} 件`);

  const pending = pendingQuantity(user.id, productId);
  if (pending + quantity > product.quantity) {
    return fail(`你还有 ${pending} 件待确认的申请，本商品库存为 ${product.quantity} 件`);
  }

  const now = new Date().toISOString();
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO orders(product_id, buyer_id, seller_id, quantity, deduct_quantity, contact, message, status, pickup_code, buyer_viewed, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?, 'pending', NULL, 0, ?, ?)`,
    )
    .run(productId, user.id, product.seller_id, quantity, contact, message, now, now);
  const orderId = Number(result.lastInsertRowid);

  if (message) {
    db.prepare(
      "INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, ?, ?, ?, 'chat', ?)",
    ).run(productId, orderId, user.id, message, now);
  }
  db.prepare(
    "INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, ?, ?, ?, 'system', ?)",
  ).run(
    productId,
    orderId,
    product.seller_id,
    `买家提交了购买申请，数量 ${quantity} 件，等待卖家确认。`,
    now,
  );

  logAction(user, "提交申请", `申请购买「${product.title}」× ${quantity}`);
  const orderRow = getDb().prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as never;
  return ok({ order: toOrderDTO(orderRow, user.id) });
}
