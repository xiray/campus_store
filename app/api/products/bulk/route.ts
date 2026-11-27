import { fail, logAction, ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";
import { sanitizeCategory } from "@/lib/products";

type Item = {
  title?: string;
  category?: string;
  price?: string | number;
  imagePath?: string | null;
};

type Body = {
  items?: Item[];
  description?: string;
  condition?: string | number;
  quantity?: string | number;
  contact?: string;
};

export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const body = await readJson<Body>(request);

  const items = Array.isArray(body.items) ? body.items.slice(0, 12) : [];
  if (items.length === 0) return fail("请至少添加一件商品");
  const description = String(body.description ?? "").trim().slice(0, 1000);
  const condition = Number(body.condition);
  const quantity = Number(body.quantity);
  const contact = String(body.contact ?? "").trim().slice(0, 60);

  if (!Number.isFinite(condition) || condition < 50 || condition > 100) {
    return fail("新旧程度应在 50–100 之间");
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return fail("数量应在 1–999 之间");
  if (!contact) return fail("请填写联系方式");

  const prepared = items.map((item) => {
    const title = String(item.title ?? "").trim();
    const price = Number(item.price);
    if (!title) throw new Error("批量发布中有一件商品缺少名称");
    if (title.length > 40) throw new Error(`「${title.slice(0, 10)}…」名称过长`);
    if (!Number.isFinite(price) || price < 0) throw new Error(`「${title}」价格不正确`);
    return {
      title,
      category: sanitizeCategory(item.category),
      price: Math.round(price * 100) / 100,
      imagePath: item.imagePath ? String(item.imagePath).slice(0, 300) : null,
    };
  });

  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO products(seller_id, title, category, price, quantity, contact, condition, description, image_path, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'on_sale', ?, ?)`,
  );

  db.exec("BEGIN");
  try {
    for (const item of prepared) {
      stmt.run(
        user.id,
        item.title,
        item.category,
        item.price,
        quantity,
        contact,
        Math.round(condition),
        description,
        item.imagePath,
        now,
        now,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return fail(error instanceof Error ? error.message : "批量发布失败");
  }

  logAction(user, "批量发布", `一次性发布了 ${prepared.length} 件商品`);
  return ok({ created: prepared.length });
}
