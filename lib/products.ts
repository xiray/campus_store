import { getDb } from "@/lib/db";
import { getUserReputationMap } from "@/lib/reputation-store";
import type { ProductDTO } from "@/lib/types";

export type ProductRow = {
  id: number;
  seller_id: number;
  title: string;
  category: string;
  price: number;
  quantity: number;
  contact: string;
  condition: number;
  description: string;
  image_path: string | null;
  status: "on_sale" | "sold";
  deleted: number;
  created_at: string;
  updated_at: string;
  comment_count?: number;
  pending_count?: number;
};

export function toProductDTO(row: ProductRow, seller: ProductDTO["seller"]): ProductDTO {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    price: row.price,
    quantity: row.quantity,
    contact: row.contact,
    condition: row.condition,
    description: row.description,
    imagePath: row.image_path,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    seller,
    commentCount: row.comment_count ?? 0,
    pendingCount: row.pending_count ?? 0,
  };
}

const SELECT_BASE = `
  SELECT p.*,
    (SELECT COUNT(*) FROM messages m WHERE m.product_id = p.id AND m.kind = 'comment') AS comment_count,
    (SELECT COUNT(*) FROM orders o WHERE o.product_id = p.id AND o.status = 'pending') AS pending_count
  FROM products p
`;

export type ListParams = {
  category?: string;
  q?: string;
  minPrice?: number;
  maxPrice?: number;
  status?: string;
  sort?: string;
  dir?: string;
  sellerId?: number;
  limit?: number;
};

export function listProducts(params: ListParams): ProductDTO[] {
  const db = getDb();
  const where: string[] = ["p.deleted = 0"];
  const args: Array<string | number> = [];

  if (params.category && params.category !== "全部") {
    where.push("p.category = ?");
    args.push(params.category);
  }
  if (params.q) {
    where.push("(p.title LIKE ? OR p.description LIKE ?)");
    const like = `%${params.q}%`;
    args.push(like, like);
  }
  if (Number.isFinite(params.minPrice)) {
    where.push("p.price >= ?");
    args.push(params.minPrice as number);
  }
  if (Number.isFinite(params.maxPrice)) {
    where.push("p.price <= ?");
    args.push(params.maxPrice as number);
  }
  const status = params.status === "all" ? "" : params.status === "sold" ? "sold" : "on_sale";
  if (status) {
    where.push("p.status = ?");
    args.push(status);
  }
  if (params.sellerId) {
    where.push("p.seller_id = ?");
    args.push(params.sellerId);
  }

  const limit = Math.min(Math.max(params.limit ?? 120, 1), 300);
  const rows = db
    .prepare(`${SELECT_BASE} WHERE ${where.join(" AND ")} ORDER BY p.created_at DESC LIMIT ?`)
    .all(...args, limit) as unknown as ProductRow[];

  const reps = getUserReputationMap();
  const dir = params.dir === "asc" ? 1 : -1;
  const sort = params.sort ?? "rep";
  const products = rows.map((row) => {
    const seller = reps.get(row.seller_id);
    return toProductDTO(
      row,
      seller ?? {
        id: row.seller_id,
        username: "未知用户",
        className: "",
        createdAt: "",
        score: 60,
        level: { key: "good", label: "良好", tone: "good", icon: "🌱" },
        stats: { listed: 0, sold: 0, bought: 0, smiles: 0, frowns: 0 },
      },
    );
  });

  products.sort((a, b) => {
    let cmp = 0;
    if (sort === "price") cmp = a.price - b.price;
    else if (sort === "title") cmp = a.title.localeCompare(b.title, "zh-Hans-CN");
    else if (sort === "created") cmp = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    else cmp = a.seller.score - b.seller.score;
    if (cmp !== 0) return cmp * dir;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });

  return products;
}

export function getProductRow(id: number): ProductRow | undefined {
  return getDb()
    .prepare(`${SELECT_BASE} WHERE p.id = ?`)
    .get(id) as unknown as ProductRow | undefined;
}

export function sanitizeCategory(value: unknown): string {
  const allowed = [
    "书本教材",
    "文具用品",
    "电子数码",
    "生活用品",
    "服装鞋帽",
    "运动器材",
    "其他",
  ];
  return typeof value === "string" && allowed.includes(value) ? value : "其他";
}
