import { ok } from "@/lib/api";
import { getDb, CARBON_FACTORS } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import type { StatsDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

function carbonFor(userId: number | null): number {
  const db = getDb();
  const sql = `SELECT p.category AS category, COALESCE(o.deduct_quantity, o.quantity) AS qty
               FROM orders o JOIN products p ON p.id = o.product_id
               WHERE o.status = 'approved'${userId === null ? "" : " AND o.seller_id = ?"}`;
  const stmt = db.prepare(sql);
  const rows = (userId === null ? stmt.all() : stmt.all(userId)) as unknown as Array<{
    category: string;
    qty: number;
  }>;
  return rows.reduce((sum, row) => sum + (CARBON_FACTORS[row.category] ?? 2) * row.qty, 0);
}

export async function GET() {
  const user = await getSessionUser();
  const db = getDb();
  const totalCarbon = carbonFor(null);
  const site = {
    users: (db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c,
    products: (db.prepare("SELECT COUNT(*) AS c FROM products WHERE deleted = 0").get() as { c: number }).c,
    onSale: (
      db.prepare("SELECT COUNT(*) AS c FROM products WHERE deleted = 0 AND status = 'on_sale'").get() as {
        c: number;
      }
    ).c,
    deals: (db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status = 'approved'").get() as { c: number }).c,
  };

  if (!user) {
    const empty: StatsDTO = {
      myBuys: 0,
      mySales: 0,
      myApplications: 0,
      myCarbon: 0,
      totalCarbon,
      badges: { applications: 0, purchases: 0, products: 0, sold: 0, favorites: 0 },
    };
    return ok({ stats: empty, site });
  }

  const myBuys = (
    db.prepare("SELECT COUNT(*) AS c FROM orders WHERE buyer_id = ? AND status = 'approved'").get(user.id) as {
      c: number;
    }
  ).c;
  const mySales = (
    db.prepare("SELECT COUNT(*) AS c FROM orders WHERE seller_id = ? AND status = 'approved'").get(user.id) as {
      c: number;
    }
  ).c;
  const myApplications = (
    db.prepare("SELECT COUNT(*) AS c FROM orders WHERE buyer_id = ? AND status = 'pending'").get(user.id) as {
      c: number;
    }
  ).c;

  const decisions = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM orders
         WHERE buyer_id = ? AND status != 'pending'
         AND (buyer_seen_at IS NULL OR updated_at > buyer_seen_at)`,
      )
      .get(user.id) as { c: number }
  ).c;
  const purchasesUnread = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM messages m JOIN orders o ON o.id = m.order_id
         WHERE o.buyer_id = ? AND o.status = 'approved' AND m.kind = 'chat' AND m.user_id = o.seller_id
         AND (o.buyer_seen_at IS NULL OR m.created_at > o.buyer_seen_at)`,
      )
      .get(user.id) as { c: number }
  ).c;
  const incoming = (
    db
      .prepare("SELECT COUNT(*) AS c FROM orders WHERE seller_id = ? AND status = 'pending'")
      .get(user.id) as { c: number }
  ).c;
  const sellerUnread = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM messages m JOIN orders o ON o.id = m.order_id
         WHERE o.seller_id = ? AND o.status = 'approved' AND m.kind = 'chat' AND m.user_id = o.buyer_id
         AND (o.seller_seen_at IS NULL OR m.created_at > o.seller_seen_at)`,
      )
      .get(user.id) as { c: number }
  ).c;

  const stats: StatsDTO = {
    myBuys,
    mySales,
    myApplications,
    myCarbon: carbonFor(user.id),
    totalCarbon,
    badges: {
      applications: decisions,
      purchases: purchasesUnread,
      products: incoming,
      sold: sellerUnread,
      favorites: 0,
    },
  };
  return ok({ stats, site });
}
