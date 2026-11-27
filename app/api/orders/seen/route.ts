import { ok, readJson, requireUser } from "@/lib/api";
import { getDb } from "@/lib/db";

type Body = { scope?: string };

export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;
  const { user } = auth;
  const body = await readJson<Body>(request);
  const scope = body.scope ?? "applications";
  const now = new Date().toISOString();
  const db = getDb();

  if (scope === "applications" || scope === "purchases") {
    db.prepare("UPDATE orders SET buyer_seen_at = ? WHERE buyer_id = ?").run(now, user.id);
    if (scope === "applications") {
      db.prepare(
        "UPDATE orders SET buyer_viewed = 1 WHERE buyer_id = ? AND status = 'approved'",
      ).run(user.id);
    }
  } else if (scope === "sold") {
    db.prepare("UPDATE orders SET seller_seen_at = ? WHERE seller_id = ?").run(now, user.id);
  } else if (scope === "incoming") {
    db.prepare("UPDATE orders SET seller_seen_at = ? WHERE seller_id = ?").run(now, user.id);
  }
  return ok({ marked: true });
}
