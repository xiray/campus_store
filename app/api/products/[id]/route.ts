import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getProductRow, toProductDTO } from "@/lib/products";
import { getUserReputation } from "@/lib/reputation-store";
import { getOrders, toOrderDTO } from "@/lib/orders";
import { getSessionUser } from "@/lib/auth";
import type { CommentDTO, ProductDTO } from "@/lib/types";
import { sanitizeCategory } from "@/lib/products";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function getComments(productId: number): CommentDTO[] {
  const rows = getDb()
    .prepare(
      `SELECT m.id, m.content, m.created_at, u.id AS uid, u.username, u.class_name
       FROM messages m JOIN users u ON u.id = m.user_id
       WHERE m.product_id = ? AND m.kind = 'comment'
       ORDER BY m.created_at ASC LIMIT 200`,
    )
    .all(productId) as unknown as Array<{
    id: number;
    content: string;
    created_at: string;
    uid: number;
    username: string;
    class_name: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    createdAt: row.created_at,
    user: { id: row.uid, username: row.username, className: row.class_name },
  }));
}

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const productId = Number(id);
  if (!Number.isFinite(productId)) return fail("无效的商品编号", 404);

  const row = getProductRow(productId);
  if (!row) return fail("商品不存在或已被删除", 404);

  const viewer = await getSessionUser();
  const isOwner = viewer?.id === row.seller_id;
  if (row.deleted === 1 && !isOwner) return fail("商品不存在或已被删除", 404);

  const seller = getUserReputation(row.seller_id);
  const product: ProductDTO = toProductDTO(row, seller);

  const db = getDb();
  const reviews = (
    db
      .prepare(
        `SELECT r.type, r.created_at, u.username FROM reviews r JOIN users u ON u.id = r.from_user_id
         WHERE r.to_user_id = ? ORDER BY r.created_at DESC LIMIT 8`,
      )
      .all(row.seller_id) as unknown as Array<{ type: string; created_at: string; username: string }>
  ).map((r) => ({ type: r.type, createdAt: r.created_at, from: r.username }));

  let orders: ReturnType<typeof toOrderDTO>[] = [];
  let myReview: string | null = null;
  if (viewer) {
    if (isOwner) {
      orders = getOrders("product_id = ? AND seller_id = ?", [productId, viewer.id], viewer.id);
    } else {
      orders = getOrders("product_id = ? AND buyer_id = ?", [productId, viewer.id], viewer.id);
      const review = db
        .prepare("SELECT type FROM reviews WHERE from_user_id = ? AND to_user_id = ?")
        .get(viewer.id, row.seller_id) as { type: string } | undefined;
      myReview = review?.type ?? null;
    }
  }

  return ok({
    product,
    comments: getComments(productId),
    orders,
    reviews,
    myReview,
    viewer: viewer ? { id: viewer.id, username: viewer.username } : null,
  });
}

type Body = {
  title?: string;
  category?: string;
  price?: number | string;
  quantity?: number | string;
  contact?: string;
  condition?: number | string;
  description?: string;
  imagePath?: string | null;
};

export async function PATCH(request: Request, ctx: Ctx) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const productId = Number((await ctx.params).id);
  const row = getProductRow(productId);
  if (!row || row.deleted === 1) return fail("商品不存在或已被删除", 404);
  if (row.seller_id !== user.id) return fail("只有发布者本人可以编辑商品", 403);

  const body = await readJson<Body>(request);
  const title = String(body.title ?? row.title).trim();
  const price = Number(body.price ?? row.price);
  const quantity = Number(body.quantity ?? row.quantity);
  const contact = String(body.contact ?? row.contact).trim().slice(0, 60);
  const condition = Number(body.condition ?? row.condition);
  const description = String(body.description ?? row.description).trim().slice(0, 1000);
  const category = body.category ? sanitizeCategory(body.category) : row.category;
  const imagePath =
    body.imagePath === undefined ? row.image_path : body.imagePath ? String(body.imagePath) : null;

  if (!title) return fail("请填写商品名称");
  if (title.length > 40) return fail("商品名称不能超过 40 个字符");
  if (!Number.isFinite(price) || price < 0) return fail("价格不正确");
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 999) return fail("数量应在 0–999 之间");
  if (!contact) return fail("请填写联系方式");
  if (!Number.isFinite(condition) || condition < 50 || condition > 100) return fail("成色应在 50–100 之间");

  const nextStatus = quantity === 0 ? "sold" : "on_sale";

  getDb()
    .prepare(
      `UPDATE products SET title = ?, category = ?, price = ?, quantity = ?, contact = ?, condition = ?,
       description = ?, image_path = ?, status = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      title,
      category,
      Math.round(price * 100) / 100,
      quantity,
      contact,
      Math.round(condition),
      description,
      imagePath,
      nextStatus,
      new Date().toISOString(),
      productId,
    );

  logAction(user, "编辑商品", `编辑「${title}」`);
  const updated = getProductRow(productId)!;
  return ok({ product: toProductDTO(updated, getUserReputation(user.id)) });
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const productId = Number((await ctx.params).id);
  const row = getProductRow(productId);
  if (!row || row.deleted === 1) return fail("商品不存在或已被删除", 404);
  if (row.seller_id !== user.id) return fail("只有发布者本人可以删除商品", 403);

  const pending = getDb()
    .prepare("SELECT COUNT(*) AS c FROM orders WHERE product_id = ? AND status = 'pending'")
    .get(productId) as { c: number };
  if (pending.c > 0) return fail(`还有 ${pending.c} 条待处理申请，请先处理后再删除`);

  getDb().prepare("UPDATE products SET deleted = 1, updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    productId,
  );
  logAction(user, "删除商品", `删除「${row.title}」`);
  return ok({ deleted: true });
}

export async function POST(request: Request, ctx: Ctx) {
  // 兼容部分客户端把留言发到商品接口的情况
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const productId = Number((await ctx.params).id);
  const row = getProductRow(productId);
  if (!row || row.deleted === 1) return fail("商品不存在或已被删除", 404);
  const body = await readJson<{ content?: string }>(request);
  const content = String(body.content ?? "").trim();
  if (!content) return fail("留言内容不能为空");
  if (content.length > 200) return fail("留言不能超过 200 字");
  const now = new Date().toISOString();
  getDb()
    .prepare("INSERT INTO messages(product_id, order_id, user_id, content, kind, created_at) VALUES (?, NULL, ?, ?, 'comment', ?)")
    .run(productId, auth.user.id, content, now);
  logAction(auth.user, "发表留言", `在「${row.title}」下留言`);
  return ok({ comments: getComments(productId) });
}
