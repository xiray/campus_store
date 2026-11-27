import { getDb } from "@/lib/db";
import { computeReputation, levelOf, type ReputationStats } from "@/lib/reputation";

export type UserRep = {
  id: number;
  username: string;
  className: string;
  createdAt: string;
  stats: ReputationStats;
  score: number;
  level: ReturnType<typeof levelOf>;
};

type Row = {
  id: number;
  username: string | null;
  class_name: string | null;
  created_at: string | null;
  listed: number;
  sold: number;
  bought: number;
  smiles: number;
  frowns: number;
};

export function getUserReputationMap(): Map<number, UserRep> {
  const db = getDb();
  const rows = db
    .prepare(
      `WITH ids AS (
         SELECT id FROM users
         UNION SELECT seller_id FROM products
         UNION SELECT buyer_id FROM orders
         UNION SELECT seller_id FROM orders
         UNION SELECT from_user_id FROM reviews
         UNION SELECT to_user_id FROM reviews
       )
       SELECT ids.id AS id,
              u.username AS username,
              u.class_name AS class_name,
              u.created_at AS created_at,
              (SELECT COUNT(*) FROM products p WHERE p.seller_id = ids.id) AS listed,
              (SELECT COUNT(*) FROM orders o WHERE o.seller_id = ids.id AND o.status = 'approved') AS sold,
              (SELECT COUNT(*) FROM orders o WHERE o.buyer_id = ids.id AND o.status = 'approved') AS bought,
              (SELECT COUNT(*) FROM reviews r WHERE r.to_user_id = ids.id AND r.type = 'smile') AS smiles,
              (SELECT COUNT(*) FROM reviews r WHERE r.to_user_id = ids.id AND r.type = 'frown') AS frowns
       FROM ids LEFT JOIN users u ON u.id = ids.id`,
    )
    .all() as unknown as Row[];

  const map = new Map<number, UserRep>();
  for (const row of rows) {
    const stats: ReputationStats = {
      listed: row.listed,
      sold: row.sold,
      bought: row.bought,
      smiles: row.smiles,
      frowns: row.frowns,
    };
    const score = computeReputation(stats);
    map.set(row.id, {
      id: row.id,
      username: row.username ?? "已注销用户",
      className: row.class_name ?? "",
      createdAt: row.created_at ?? "",
      stats,
      score,
      level: levelOf(score),
    });
  }
  return map;
}

export function getUserReputation(id: number): UserRep {
  const map = getUserReputationMap();
  return (
    map.get(id) ?? {
      id,
      username: "未知用户",
      className: "",
      createdAt: "",
      stats: { listed: 0, sold: 0, bought: 0, smiles: 0, frowns: 0 },
      score: 60,
      level: levelOf(60),
    }
  );
}

export function getLeaderboard(): UserRep[] {
  const list = [...getUserReputationMap().values()];
  return list.sort((a, b) => b.score - a.score || a.username.localeCompare(b.username, "zh-Hans-CN"));
}
