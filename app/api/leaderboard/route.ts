import { ok } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { getLeaderboard } from "@/lib/reputation-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  const leaderboard = getLeaderboard().slice(0, 50);
  const myRank = user ? leaderboard.findIndex((item) => item.id === user.id) + 1 : 0;
  return ok({
    leaderboard,
    myRank: myRank > 0 ? myRank : null,
    total: leaderboard.length,
  });
}
