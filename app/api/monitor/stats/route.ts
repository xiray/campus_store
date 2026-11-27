import { ok } from "@/lib/api";
import { getDb, CARBON_FACTORS } from "@/lib/db";
import { getUserReputationMap } from "@/lib/reputation-store";

export const dynamic = "force-dynamic";

function localDay(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function GET() {
  const db = getDb();

  const categories = (
    db
      .prepare(
        "SELECT category AS name, COUNT(*) AS count FROM products WHERE deleted = 0 GROUP BY category",
      )
      .all() as unknown as Array<{ name: string; count: number }>
  );
  const sold = (
    db.prepare("SELECT COUNT(*) AS c FROM products WHERE deleted = 0 AND status = 'sold'").get() as {
      c: number;
    }
  ).c;
  const onSale = (
    db.prepare("SELECT COUNT(*) AS c FROM products WHERE deleted = 0 AND status = 'on_sale'").get() as {
      c: number;
    }
  ).c;

  const days: string[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const pad = (n: number) => String(n).padStart(2, "0");
    days.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  }

  const userRows = db.prepare("SELECT created_at FROM users").all() as unknown as Array<{
    created_at: string;
  }>;
  const regMap = new Map<string, number>();
  for (const row of userRows) {
    const day = localDay(row.created_at);
    regMap.set(day, (regMap.get(day) ?? 0) + 1);
  }

  const saleRows = db
    .prepare(
      `SELECT o.updated_at AS at, p.category AS category, COALESCE(o.deduct_quantity, o.quantity) AS qty
       FROM orders o LEFT JOIN products p ON p.id = o.product_id
       WHERE o.status = 'approved'`,
    )
    .all() as unknown as Array<{ at: string; category: string; qty: number }>;
  const saleMap = new Map<string, number>();
  let totalCarbon = 0;
  for (const row of saleRows) {
    const day = localDay(row.at);
    saleMap.set(day, (saleMap.get(day) ?? 0) + 1);
    totalCarbon += (CARBON_FACTORS[row.category] ?? 2) * row.qty;
  }

  const registrations = days.map((date) => ({ date, count: regMap.get(date) ?? 0 }));
  const sales = days.map((date) => ({ date, count: saleMap.get(date) ?? 0 }));

  const reps = getUserReputationMap();
  const users = (
    db
      .prepare(
        `SELECT u.id, u.username, u.class_name, u.created_at,
                (SELECT COUNT(*) FROM products p WHERE p.seller_id = u.id AND p.deleted = 0) AS products,
                (SELECT COUNT(*) FROM orders o WHERE o.buyer_id = u.id) AS orders,
                (SELECT COUNT(*) FROM orders o WHERE o.seller_id = u.id AND o.status = 'approved') AS sold,
                (SELECT COUNT(*) FROM messages m WHERE m.user_id = u.id AND m.kind = 'comment') AS comments
         FROM users u ORDER BY u.created_at ASC`,
      )
      .all() as unknown as Array<{
      id: number;
      username: string;
      class_name: string;
      created_at: string;
      products: number;
      orders: number;
      sold: number;
      comments: number;
    }>
  ).map((u) => {
    const rep = reps.get(u.id);
    return {
      id: u.id,
      username: u.username,
      className: u.class_name,
      createdAt: u.created_at,
      products: u.products,
      orders: u.orders,
      sold: u.sold,
      comments: u.comments,
      score: rep?.score ?? 60,
      level: rep?.level ?? { key: "good", label: "良好", tone: "good", icon: "🌱" },
    };
  });

  return ok({
    categories,
    sold,
    onSale,
    registrations,
    sales,
    users,
    totalCarbon: Math.round(totalCarbon * 10) / 10,
  });
}
