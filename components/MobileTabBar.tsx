"use client";

import Link from "next/link";

type TabKey = "market" | "monitor" | "mine" | "intro";

function TabIcon({ name }: { name: "home" | "chart" | "user" | "book" }) {
  const common = {
    width: 23,
    height: 23,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "home") {
    return (
      <svg {...common}>
        <path d="M3 10.6 12 3l9 7.6" />
        <path d="M5 9.6V20h5v-6h4v6h5V9.6" />
      </svg>
    );
  }
  if (name === "chart") {
    return (
      <svg {...common}>
        <rect x="3.5" y="12" width="4" height="8" rx="1.2" />
        <rect x="10" y="7" width="4" height="13" rx="1.2" />
        <rect x="16.5" y="4" width="4" height="16" rx="1.2" />
      </svg>
    );
  }
  if (name === "user") {
    return (
      <svg {...common}>
        <circle cx="12" cy="8" r="4" />
        <path d="M4.5 21c1.4-4 4.2-6 7.5-6s6.1 2 7.5 6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 5.2A2.2 2.2 0 0 1 6.2 3H20v18H6.2A2.2 2.2 0 0 1 4 18.8z" />
      <path d="M8 3v18" />
    </svg>
  );
}

export default function MobileTabBar({
  active,
  unread = 0,
  onPublish,
  onMine,
}: {
  active: TabKey;
  unread?: number;
  onPublish?: () => void;
  onMine?: () => void;
}) {
  const publishInner = (
    <>
      <span className="plus">＋</span>
      <span>发布</span>
    </>
  );
  const mineInner = (
    <>
      <span style={{ position: "relative", display: "inline-flex" }}>
        <TabIcon name="user" />
        {unread > 0 && <span className="tabbar-dot">{unread > 9 ? "9+" : unread}</span>}
      </span>
      <span>我的</span>
    </>
  );

  return (
    <nav className="tabbar" aria-label="底部导航">
      <Link href="/" className={`tabbar-item ${active === "market" ? "active" : ""}`}>
        <TabIcon name="home" />
        <span>市场</span>
      </Link>
      <Link href="/monitor" className={`tabbar-item ${active === "monitor" ? "active" : ""}`}>
        <TabIcon name="chart" />
        <span>监控</span>
      </Link>

      {onPublish ? (
        <button type="button" className="tabbar-publish" onClick={onPublish} aria-label="发布闲置">
          {publishInner}
        </button>
      ) : (
        <Link href="/?publish=1" className="tabbar-publish" aria-label="发布闲置">
          {publishInner}
        </Link>
      )}

      {onMine ? (
        <button
          type="button"
          className={`tabbar-item ${active === "mine" ? "active" : ""}`}
          onClick={onMine}
          data-fly-target="my"
        >
          {mineInner}
        </button>
      ) : (
        <Link
          href="/?mine=1"
          className={`tabbar-item ${active === "mine" ? "active" : ""}`}
          data-fly-target="my"
        >
          {mineInner}
        </Link>
      )}

      <Link href="/intro" className={`tabbar-item ${active === "intro" ? "active" : ""}`}>
        <TabIcon name="book" />
        <span>介绍</span>
      </Link>
    </nav>
  );
}
