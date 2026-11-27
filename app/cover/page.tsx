"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import TopBar from "@/components/TopBar";
import AuthModal from "@/components/AuthModal";
import { PenguinFloat, PenguinMini } from "@/components/Penguin";
import { ToastProvider, useToast } from "@/components/Toast";
import { api } from "@/lib/client";
import { categoryMeta, money } from "@/lib/format";
import type { ProductDTO, ReputationDTO, SiteStatsDTO, StatsDTO, UserDTO } from "@/lib/types";

function Cover() {
  const router = useRouter();
  const toast = useToast();
  const [user, setUser] = useState<UserDTO | null>(null);
  const [rep, setRep] = useState<ReputationDTO | null>(null);
  const [stats, setStats] = useState<StatsDTO | null>(null);
  const [site, setSite] = useState<SiteStatsDTO | null>(null);
  const [products, setProducts] = useState<ProductDTO[] | null>(null);
  const [showAuth, setShowAuth] = useState(false);

  useEffect(() => {
    api<{ user: UserDTO | null; reputation: ReputationDTO | null }>("/api/auth/me")
      .then((res) => {
        setUser(res.user);
        setRep(res.reputation);
      })
      .catch(() => {});
    api<{ stats: StatsDTO; site: SiteStatsDTO }>("/api/stats")
      .then((res) => {
        setStats(res.stats);
        setSite(res.site);
      })
      .catch(() => {});
    api<{ products: ProductDTO[] }>("/api/products?status=on_sale&sort=created&dir=desc&limit=4")
      .then((res) => setProducts(res.products))
      .catch(() => setProducts([]));
  }, []);

  const totalCarbon = stats?.totalCarbon ?? 0;

  return (
    <>
      <TopBar
        user={user}
        reputation={rep}
        active="cover"
        onOpenAuth={() => setShowAuth(true)}
        onOpenMine={() => router.push("/?mine=1")}
        onLogout={async () => {
          await api("/api/auth/logout", { method: "POST" }).catch(() => {});
          setUser(null);
          setRep(null);
          toast.info("已退出登录");
        }}
      />

      <main className="shell cover-main">
        <section className="cover-hero">
          <div className="cover-copy">
            <div className="eyebrow">
              <span className="live-dot" /> 校园闲置 · 低碳循环 · 实时监控
            </div>
            <h1 className="cover-title">
              让闲置在校园里
              <br />
              <span className="gradient-text">继续发光</span>
              <span style={{ marginLeft: 10, verticalAlign: "middle" }}>
                <PenguinMini onSay={(text) => toast.info(text)} />
              </span>
            </h1>
            <p className="cover-sub">
              一个面向校内的闲置交易平台：发布、申请、审批、留言私聊、信誉分、碳减排，
              外加一套真实查询 SQLite 的实时监控面板。旧物不旧，循环有光。
            </p>

            <div className="hero-actions">
              <Link href="/" className="btn btn-primary btn-lg">
                进入闲置市场 →
              </Link>
              <Link href="/monitor" className="btn btn-outline btn-lg">
                看监控面板
              </Link>
              <Link href="/intro" className="btn btn-ghost btn-lg">
                项目介绍
              </Link>
            </div>

            <div className="cover-badges">
              <span className="tag">♻️ 闲置流转</span>
              <span className="tag">🌱 碳减排统计</span>
              <span className="tag">⭐ 信誉体系</span>
              <span className="tag">🤖 DeepSeek 识别</span>
              <span className="tag">📊 实时监控</span>
            </div>
          </div>

          <div className="hero-panel cover-panel">
            <div className="hero-panel-label">CAMPUS REUSE · LIVE</div>
            <h3>
              今天校园有 <span style={{ color: "var(--brand)" }}>{site?.onSale ?? "…"}</span> 件闲置等新主人
            </h3>
            <div className="hero-mini-grid">
              <div className="hero-mini">
                <b>{site?.products ?? "—"}</b>
                <span>校园商品</span>
              </div>
              <div className="hero-mini">
                <b>{site?.deals ?? "—"}</b>
                <span>已完成交易</span>
              </div>
              <div className="hero-mini">
                <b>{carbonText(totalCarbon)}</b>
                <span>全站碳减排</span>
              </div>
              <div className="hero-mini">
                <b>{site?.users ?? "—"}</b>
                <span>注册同学</span>
              </div>
            </div>

            <div className="cover-latest">
              <div className="cover-latest-head">
                <span>🆕 最新上架</span>
                <Link href="/" className="link-btn">
                  全部 →
                </Link>
              </div>
              {products === null ? (
                <div className="tiny">正在加载…</div>
              ) : products.length === 0 ? (
                <div className="tiny">还没有在售商品</div>
              ) : (
                products.map((product) => {
                  const meta = categoryMeta(product.category);
                  return (
                    <Link key={product.id} href={`/product/${product.id}`} className="cover-latest-item">
                      <span className="cover-latest-title">
                        <span aria-hidden>{meta.icon}</span>
                        {product.title}
                      </span>
                      <b>{money(product.price)}</b>
                    </Link>
                  );
                })
              )}
            </div>

            <div className="hero-top-link">
              <span>🩺 服务健康每 5 秒检查一次</span>
              <Link href="/monitor" style={{ color: "var(--brand)", fontWeight: 600 }}>
                监控面板 →
              </Link>
            </div>
          </div>
        </section>

        <section className="cover-features">
          <div className="cover-feature">
            <span className="cover-feature-ico">📦</span>
            <h4>发布闲置</h4>
            <p>上传图片后 AI 自动回填名称、类别、价格与成色，也支持一次批量发布多件。</p>
          </div>
          <div className="cover-feature">
            <span className="cover-feature-ico">🤝</span>
            <h4>申请与审批</h4>
            <p>买家提交申请，卖家调整扣减数量；同意即扣库存、生成 4 位取货密码。</p>
          </div>
          <div className="cover-feature">
            <span className="cover-feature-ico">🌱</span>
            <h4>信誉与减碳</h4>
            <p>成交与评价累计信誉分，已售商品按类别系数换算成碳减排，全站实时统计。</p>
          </div>
        </section>

        <section className="cover-cta">
          <div>
            <h3>有闲置想出手？</h3>
            <p>一分钟发布，让课本、台灯、球拍在校园里继续发光。</p>
          </div>
          <div className="pill-row">
            <Link href="/?publish=1" className="btn btn-primary btn-lg">
              ＋ 发布闲置
            </Link>
            <Link href="/" className="btn btn-outline btn-lg">
              先逛逛市场
            </Link>
          </div>
        </section>
      </main>

      <footer className="shell footer cover-footer">
        <div>
          ♻️ 校园旧物回收市场 · Next.js 15 + React 19 + SQLite
          <div className="tiny" style={{ marginTop: 4 }}>
            让闲置在校园里继续发光
          </div>
        </div>
        <div className="footer-links">
          <Link href="/">闲置市场</Link>
          <Link href="/monitor">监控面板</Link>
          <Link href="/intro">项目介绍</Link>
        </div>
      </footer>

      <PenguinFloat />

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={(nextUser) => {
            setUser(nextUser);
            api<{ reputation: ReputationDTO | null }>("/api/auth/me")
              .then((res) => setRep(res.reputation))
              .catch(() => {});
            setShowAuth(false);
          }}
        />
      )}
    </>
  );
}

function carbonText(value: number): string {
  return `${value.toFixed(1)} kg`;
}

export default function Page() {
  return (
    <ToastProvider>
      <Cover />
    </ToastProvider>
  );
}
