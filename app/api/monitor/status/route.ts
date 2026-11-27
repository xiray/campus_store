import { ok } from "@/lib/api";
import { monitorSummary, runCheck } from "@/lib/monitor";
import { getDeepseekPublic } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const record = runCheck();
  const summary = monitorSummary(record);
  return ok({
    serverTime: new Date().toISOString(),
    ...summary,
    deepseek: getDeepseekPublic(),
  });
}

export async function POST() {
  const record = runCheck();
  const summary = monitorSummary(record);
  return ok({ serverTime: new Date().toISOString(), ...summary, deepseek: getDeepseekPublic() });
}
