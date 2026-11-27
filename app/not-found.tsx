import Link from "next/link";

export default function NotFound() {
  return (
    <main
      className="shell"
      style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: "60px 0" }}
    >
      <div style={{ textAlign: "center", maxWidth: 460 }}>
        <div style={{ fontSize: 64, lineHeight: 1 }}>🐧</div>
        <h1 style={{ fontSize: 30, fontWeight: 800, marginTop: 16, letterSpacing: "-0.6px" }}>
          这个页面走丢了
        </h1>
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
          它可能被删除、链接写错了，或者企鹅把它藏起来了。回市场看看有没有新的闲置吧。
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 24 }}>
          <Link className="btn btn-primary" href="/">
            返回闲置市场
          </Link>
          <Link className="btn btn-outline" href="/intro">
            看看使用说明
          </Link>
        </div>
      </div>
    </main>
  );
}
