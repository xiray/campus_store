import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";
import { listProducts } from "@/lib/products";
import { getUserReputation } from "@/lib/reputation-store";
import type { ProductDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const num = (key: string) => {
    const raw = url.searchParams.get(key);
    if (raw === null || raw === "") return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const products = listProducts({
    category: url.searchParams.get("category") ?? undefined,
    q: url.searchParams.get("q")?.trim() || undefined,
    minPrice: num("minPrice"),
    maxPrice: num("maxPrice"),
    status: url.searchParams.get("status") ?? undefined,
    sort: url.searchParams.get("sort") ?? undefined,
    dir: url.searchParams.get("dir") ?? undefined,
    sellerId: num("sellerId"),
    limit: num("limit"),
  });
  return ok({ products });
}

type Body = {
  title?: string;
  category?: string;
  price?: string | number;
  quantity?: string | number;
  contact?: string;
  condition?: string | number;
  description?: string;
  imagePath?: string | null;
};

export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const body = await readJson<Body>(request);

  const title = String(body.title ?? "").trim();
  const category = String(body.category ?? "其他");
  const price = Number(body.price);
  const quantity = Number(body.quantity);
  const contact = String(body.contact ?? "").trim().slice(0, 60);
  const condition = Number(body.condition);
  const description = String(body.description ?? "").trim().slice(0, 1000);
  const imagePath = body.imagePath ? String(body.imagePath).slice(0, 300) : null;

  if (!title) return fail("请填写商品名称");
  if (title.length > 40) return fail("商品名称不能超过 40 个字符");
  if (!Number.isFinite(price) || price < 0) return fail("请填写正确的价格（0 表示免费赠送）");
  if (!Number.isInteger(quantity) || quantity < 1) return fail("数量至少为 1");
  if (quantity > 999) return fail("数量过大");
  if (!contact) return fail("请填写联系方式");
  if (!Number.isFinite(condition) || condition < 50 || condition > 100) {
    return fail("新旧程度应在 50–100 之间");
  }

  const now = new Date().toISOString();
  const result = getDb()
    .prepare(
      `INSERT INTO products(seller_id, title, category, price, quantity, contact, condition, description, image_path, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'on_sale', ?, ?)`,
    )
    .run(
      user.id,
      title,
      category,
      Math.round(price * 100) / 100,
      quantity,
      contact,
      Math.round(condition),
      description,
      imagePath,
      now,
      now,
    );

  logAction(user, "发布商品", `发布「${title}」（${category}，${price} 元）`);
  const product: ProductDTO = {
    id: Number(result.lastInsertRowid),
    title,
    category,
    price,
    quantity,
    contact,
    condition,
    description,
    imagePath,
    status: "on_sale",
    createdAt: now,
    updatedAt: now,
    seller: getUserReputation(user.id),
    commentCount: 0,
  };
  return ok({ product });
}
