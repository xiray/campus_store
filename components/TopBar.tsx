"use client";

import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { Avatar, RepBadge } from "@/components/Bits";
import type { ReputationDTO, UserDTO } from "@/lib/types";

export default function TopBar({
  user,
  reputation,
  active,
  onOpenAuth,
  onOpenMine,
  onLogout,
  onOpenLeaderboard,
  unread,
}: {
  user: UserDTO | null;
  reputation: ReputationDTO | null;
  active: "home" | "monitor" | "intro" | "detail" | "cover";
  onOpenAuth?: () => void;
  onOpenMine?: () => void;
  onLogout?: () => void;
  onOpenLeaderboard?: () => void;
  unread?: number;
}) {
  return (
    <header className="topbar">
      <div className="shell">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <span className="brand-logo">♻️</span>
            <span className="brand-text">
              <strong>校园旧物回收市场</strong>
              <span>CAMPUS REUSE MARKET</span>
            </span>
          </Link>

          <nav className="nav">
            <Link href="/" className={`nav-link ${active === "home" ? "active" : ""}`}>
              闲置市场
            </Link>
            <Link href="/monitor" className={`nav-link ${active === "monitor" ? "active" : ""}`}>
              监控面板
            </Link>
            <Link href="/intro" className={`nav-link ${active === "intro" ? "active" : ""}`}>
              项目介绍
            </Link>
            <Link href="/cover" className={`nav-link ${active === "cover" ? "active" : ""}`}>
              封面
            </Link>
          </nav>

          <div className="nav-actions">
            {onOpenLeaderboard && (
              <button className="icon-btn" onClick={onOpenLeaderboard} title="信誉排行榜" aria-label="信誉排行榜">
                🏆
              </button>
            )}
            <ThemeToggle />
            {user ? (
              <>
                {reputation && (
                  <span className="nav-rep" title="我的信誉分">
                    <RepBadge rep={reputation} showScore />
                  </span>
                )}
                <button className="user-chip" onClick={onOpenMine} title="我的管理" data-fly-target="my">
                  <span style={{ position: "relative", display: "inline-flex" }}>
                    <Avatar name={user.username} size={30} />
                    {(unread ?? 0) > 0 && <span className="chip-dot" />}
                  </span>
                  <span className="user-chip-meta">
                    <b>{user.username}</b>
                    <span>{user.className}</span>
                  </span>
                </button>
                <button className="icon-btn" onClick={onLogout} title="退出登录" aria-label="退出登录">
                  ↪
                </button>
              </>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={onOpenAuth}>
                登录 / 注册
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
