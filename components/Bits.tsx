"use client";

import type { ReputationDTO } from "@/lib/types";

export function RepBadge({
  rep,
  showScore = true,
  size,
}: {
  rep: Pick<ReputationDTO, "score" | "level">;
  showScore?: boolean;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={`rep-badge ${rep.level.tone}`}
      style={size === "sm" ? { fontSize: 10.5, padding: "1px 7px" } : undefined}
      title={`信誉分 ${rep.score} · ${rep.level.label}`}
    >
      {rep.level.icon} {rep.level.label}
      {showScore && <span style={{ opacity: 0.75 }}>{rep.score}</span>}
    </span>
  );
}

export function Avatar({
  name,
  size = 32,
  gradient,
}: {
  name: string;
  size?: number;
  gradient?: string;
}) {
  const palettes = [
    "linear-gradient(135deg,#0ea5e9,#6366f1)",
    "linear-gradient(135deg,#10b981,#0d9488)",
    "linear-gradient(135deg,#f59e0b,#ef4444)",
    "linear-gradient(135deg,#8b5cf6,#ec4899)",
    "linear-gradient(135deg,#14b8a6,#3b82f6)",
  ];
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % palettes.length;
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, size * 0.42),
        background: gradient ?? palettes[Math.abs(hash)],
      }}
      aria-hidden
    >
      {name.slice(0, 1)}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  if (status === "approved") return <span className="status-pill approved">已同意</span>;
  if (status === "rejected") return <span className="status-pill rejected">已拒绝</span>;
  return <span className="status-pill pending">待卖家确认</span>;
}

export function Empty({
  emoji = "🍃",
  title,
  desc,
}: {
  emoji?: string;
  title: string;
  desc?: string;
}) {
  return (
    <div className="empty">
      <span className="emoji">{emoji}</span>
      <div style={{ fontWeight: 700, color: "var(--text-2)" }}>{title}</div>
      {desc && <div className="tiny" style={{ marginTop: 4 }}>{desc}</div>}
    </div>
  );
}

export function Spinner({ text = "加载中…" }: { text?: string }) {
  return (
    <div className="tiny" style={{ padding: "30px 0", textAlign: "center" }}>
      <span className="spin" style={{ display: "inline-block", marginRight: 6 }}>
        🌀
      </span>
      {text}
    </div>
  );
}
