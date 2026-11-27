import { getDb } from "@/lib/db";

export type CheckRecord = {
  at: string;
  ok: boolean;
  latencyMs: number;
  counts: {
    products: number;
    pending: number;
    approved: number;
    rejected: number;
    comments: number;
    users: number;
  };
  error?: string;
};

declare global {
  // eslint-disable-next-line no-var
  var __campusChecks: CheckRecord[] | undefined;
}

const MAX_CHECKS = 240;

function count(sql: string): number {
  try {
    return (getDb().prepare(sql).get() as { c: number }).c;
  } catch {
    return 0;
  }
}

export function runCheck(): CheckRecord {
  const started = performance.now();
  let ok = true;
  let error: string | undefined;
  const counts = {
    products: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    comments: 0,
    users: 0,
  };
  try {
    // 真查一次 SQLite：SELECT 1 + 各业务表计数
    getDb().prepare("SELECT 1 AS ok").get();
    counts.products = count("SELECT COUNT(*) AS c FROM products WHERE deleted = 0");
    counts.pending = count("SELECT COUNT(*) AS c FROM orders WHERE status = 'pending'");
    counts.approved = count("SELECT COUNT(*) AS c FROM orders WHERE status = 'approved'");
    counts.rejected = count("SELECT COUNT(*) AS c FROM orders WHERE status = 'rejected'");
    counts.comments = count("SELECT COUNT(*) AS c FROM messages WHERE kind = 'comment'");
    counts.users = count("SELECT COUNT(*) AS c FROM users");
  } catch (e) {
    ok = false;
    error = e instanceof Error ? e.message : String(e);
  }
  const latencyMs = Math.max(0, Math.round((performance.now() - started) * 10) / 10);
  const record: CheckRecord = { at: new Date().toISOString(), ok, latencyMs, counts, error };
  const list = history();
  list.push(record);
  if (list.length > MAX_CHECKS) list.splice(0, list.length - MAX_CHECKS);
  return record;
}

export function history(): CheckRecord[] {
  if (!globalThis.__campusChecks) globalThis.__campusChecks = [];
  return globalThis.__campusChecks;
}

export function clearChecks(): number {
  const n = history().length;
  globalThis.__campusChecks = [];
  return n;
}

export function latestCheck(): CheckRecord {
  return history()[history().length - 1] ?? runCheck();
}

export function monitorSummary(record: CheckRecord) {
  const list = history();
  const recent = list.slice(-20);
  const total = list.length;
  const online = list.filter((c) => c.ok).length;
  const avgLatency =
    total === 0 ? 0 : Math.round((list.reduce((sum, c) => sum + c.latencyMs, 0) / total) * 10) / 10;
  return {
    latest: record,
    history: recent,
    totalChecks: total,
    onlineRate: total === 0 ? 1 : online / total,
    avgLatency,
    startedAt: list[0]?.at ?? record.at,
    dbSize: 0,
  };
}
