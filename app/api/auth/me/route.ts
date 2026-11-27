import { getSessionUser } from "@/lib/auth";
import { ok } from "@/lib/api";
import { getUserReputation } from "@/lib/reputation-store";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return ok({ user: null, reputation: null });
  return ok({ user, reputation: getUserReputation(user.id) });
}
