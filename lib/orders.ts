import { getDb } from "@/lib/db";
import { getUserReputationMap } from "@/lib/reputation-store";
import type { OrderDTO, ProductDTO } from "@/lib/types";

export type OrderRow = {
  id: number;
  product_id: number;
  buyer_id: number;
  seller_id: number;
  quantity: number;
  deduct_quantity: number | null;
  contact: string;
  message: string;
  status: "pending" | "approved" | "rejected";
  pickup_code: string | null;
  buyer_viewed: number;
  buyer_seen_at: string | null;
  seller_seen_at: string | null;
  created_at: string;
  updated_at: string;
};

type ProductLite = {
  id: number;
  title: string;
  category: string;
  price: number;
  quantity: number;
  status: string;
  image_path: string | null;
  deleted: number;
};

function unreadCount(order: OrderRow, viewer: "buyer" | "seller"): number {
  const counterpart = viewer === "buyer" ? order.seller_id : order.buyer_id;
  const seenAt = viewer === "buyer" ? order.buyer_seen_at : order.seller_seen_at;
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS c FROM messages
       WHERE order_id = ? AND kind = 'chat' AND user_id = ? AND (? IS NULL OR created_at > ?)`,
    )
    .get(order.id, counterpart, seenAt, seenAt) as { c: number };
  return row.c;
}

export function toOrderDTO(order: OrderRow, viewerId: number): OrderDTO {
  const db = getDb();
  const product =
    (db
      .prepare(
        "SELECT id, title, category, price, quantity, status, image_path, deleted FROM products WHERE id = ?",
      )
      .get(order.product_id) as unknown as ProductLite | undefined) ?? null;
  const reps = getUserReputationMap();
  const fallback = (id: number, name: string): ProductDTO["seller"] => ({
    id,
    username: name,
    className: "",
    createdAt: "",
    score: 60,
    level: { key: "good", label: "良好", tone: "good", icon: "🌱" },
    stats: { listed: 0, sold: 0, bought: 0, smiles: 0, frowns: 0 },
  });

  return {
    id: order.id,
    productId: order.product_id,
    quantity: order.quantity,
    deductQuantity: order.deduct_quantity,
    contact: order.contact,
    message: order.message,
    status: order.status,
    pickupCode: order.pickup_code,
    buyerViewed: order.buyer_viewed,
    buyerSeenAt: order.buyer_seen_at,
    sellerSeenAt: order.seller_seen_at,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    product: product
      ? {
          id: product.id,
          title: product.title,
          category: product.category,
          price: product.price,
          quantity: product.quantity,
          status: product.status,
          imagePath: product.image_path,
          deleted: product.deleted === 1,
        }
      : {
          id: order.product_id,
          title: "商品已删除",
          category: "其他",
          price: 0,
          quantity: 0,
          status: "deleted",
          imagePath: null,
          deleted: true,
        },
    buyer: reps.get(order.buyer_id) ?? fallback(order.buyer_id, "买家"),
    seller: reps.get(order.seller_id) ?? fallback(order.seller_id, "卖家"),
    unread: unreadCount(order, viewerId === order.buyer_id ? "buyer" : "seller"),
  };
}

export function getOrderRow(id: number): OrderRow | undefined {
  return getDb().prepare("SELECT * FROM orders WHERE id = ?").get(id) as unknown as
    | OrderRow
    | undefined;
}

export function getOrders(whereSql: string, args: Array<number | string>, viewerId: number): OrderDTO[] {
  const rows = getDb()
    .prepare(`SELECT * FROM orders WHERE ${whereSql} ORDER BY updated_at DESC LIMIT 100`)
    .all(...args) as unknown as OrderRow[];
  return rows.map((row) => toOrderDTO(row, viewerId));
}

export function pendingQuantity(buyerId: number, productId: number): number {
  const row = getDb()
    .prepare(
      "SELECT COALESCE(SUM(quantity), 0) AS total FROM orders WHERE buyer_id = ? AND product_id = ? AND status = 'pending'",
    )
    .get(buyerId, productId) as { total: number };
  return row.total;
}
