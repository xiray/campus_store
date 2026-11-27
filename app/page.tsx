"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import TopBar from "@/components/TopBar";
import Filters, { DEFAULT_FILTERS, type FilterState } from "@/components/Filters";
import ProductCard from "@/components/ProductCard";
import PublishModal from "@/components/PublishModal";
import MyPanel from "@/components/MyPanel";
import AuthModal from "@/components/AuthModal";
import FavoritesModal from "@/components/FavoritesModal";
import LeaderboardModal from "@/components/LeaderboardModal";
import RulesModal from "@/components/RulesModal";
import AdminClearModal from "@/components/AdminClearModal";
import EasterEgg from "@/components/EasterEgg";
import Modal from "@/components/Modal";
import Confetti from "@/components/Confetti";
import { PenguinFloat, PenguinMini } from "@/components/Penguin";
import MobileTabBar from "@/components/MobileTabBar";
import { ToastProvider, useToast } from "@/components/Toast";
import { Avatar, Empty, RepBadge, Spinner } from "@/components/Bits";
import { api } from "@/lib/client";
import { flyToMy } from "@/lib/fly";
import { carbon, categoryMeta, money, timeAgo } from "@/lib/format";
import type {
  OrderDTO,
  ProductDTO,
  ReputationDTO,
  SiteStatsDTO,
  StatsDTO,
  UserDTO,
} from "@/lib/types";

const FAV_KEY = "campus-favorites";
const NOTIFIED_KEY = "campus-notified-deals";

function readFavorites(): number[] {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is number => typeof item === "number") : [];
  } catch {
    return [];
  }
}

function Home() {
  const toast = useToast();
  const [user, setUser] = useState<UserDTO | null>(null);
  const [reputation, setReputation] = useState<ReputationDTO | null>(null);
  const [stats, setStats] = useState<StatsDTO | null>(null);
  const [site, setSite] = useState<SiteStatsDTO | null>(null);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [favorites, setFavorites] = useState<number[]>([]);
  const [leaders, setLeaders] = useState<ReputationDTO[]>([]);
  const [aiConfigured, setAiConfigured] = useState(false);

  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [showPublish, setShowPublish] = useState(false);
  const [publishMode, setPublishMode] = useState<"single" | "bulk">("single");
  const [showMy, setShowMy] = useState(false);
  const [showGuestFav, setShowGuestFav] = useState(false);
  const [myTab, setMyTab] = useState<"applications" | "purchases" | "products" | "sold" | "favorites">(
    "applications",
  );
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showAdminClear, setShowAdminClear] = useState(false);
  const [deal, setDeal] = useState<OrderDTO | null>(null);
  const [banner, setBanner] = useState("");
  const [confetti, setConfetti] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (filters.category !== "全部") params.set("category", filters.category);
    if (filters.q.trim()) params.set("q", filters.q.trim());
    if (filters.status) params.set("status", filters.status);
    if (filters.sort) params.set("sort", filters.sort);
    if (filters.dir) params.set("dir", filters.dir);
    if (filters.minPrice !== undefined) params.set("minPrice", String(filters.minPrice));
    if (filters.maxPrice !== undefined) params.set("maxPrice", String(filters.maxPrice));
    return params.toString();
  }, [filters]);

  const refreshProducts = useCallback(async () => {
    try {
      const res = await api<{ products: ProductDTO[] }>(`/api/products?${query}`);
      setProducts(res.products);
    } catch {
      // 轮询失败时静默处理
    } finally {
      setLoading(false);
    }
  }, [query]);

  const refreshStats = useCallback(async () => {
    try {
      const res = await api<{ stats: StatsDTO; site: SiteStatsDTO }>("/api/stats");
      setStats(res.stats);
      setSite(res.site);
    } catch {
      // ignore
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const res = await api<{ user: UserDTO | null; reputation: ReputationDTO | null }>("/api/auth/me");
      setUser(res.user);
      setReputation(res.reputation);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    setFavorites(readFavorites());
    refreshMe();
    refreshStats();
    api<{ leaderboard: ReputationDTO[] }>("/api/leaderboard")
      .then((res) => setLeaders(res.leaderboard.slice(0, 5)))
      .catch(() => {});
    api<{ deepseek: { configured: boolean } }>("/api/monitor/settings")
      .then((res) => setAiConfigured(res.deepseek.configured))
      .catch(() => {});
  }, [refreshMe, refreshStats]);

  // 支持从底部导航/其他页面跳转：/?mine=1 或 /?publish=1
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wantMine = params.get("mine") === "1";
    const wantPublish = params.get("publish") === "1";
    if (!wantMine && !wantPublish) return;

    if (!user) {
      setAuthMode("login");
      setShowAuth(true);
      return;
    }

    if (wantPublish) {
      setPublishMode("single");
      setShowPublish(true);
    }
    if (wantMine) {
      setMyTab("applications");
      setShowMy(true);
    }
    params.delete("mine");
    params.delete("publish");
    const search = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (search ? `?${search}` : ""));
  }, [user]);

  useEffect(() => {
    refreshProducts();
    const timer = window.setInterval(() => {
      if (!document.hidden) refreshProducts();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refreshProducts]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      refreshStats();
      refreshMe();
    }, 5000);
    const leaderTimer = window.setInterval(() => {
      if (document.hidden) return;
      api<{ leaderboard: ReputationDTO[] }>("/api/leaderboard")
        .then((res) => setLeaders(res.leaderboard.slice(0, 5)))
        .catch(() => {});
      api<{ deepseek: { configured: boolean } }>("/api/monitor/settings")
        .then((res) => setAiConfigured(res.deepseek.configured))
        .catch(() => {});
    }, 30000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(leaderTimer);
    };
  }, [refreshMe, refreshStats]);

  useEffect(() => {
    if (!banner) return;
    const timer = window.setTimeout(() => setBanner(""), 4000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  // 轮询到“已同意且未提醒过”的申请：撒花 + 弹窗 + 横幅
  useEffect(() => {
    if (!user || !stats || stats.badges.applications === 0) return;
    let cancelled = false;
    api<{ orders: OrderDTO[] }>("/api/orders?scope=applications")
      .then((res) => {
        if (cancelled) return;
        let notified: number[] = [];
        try {
          notified = JSON.parse(localStorage.getItem(NOTIFIED_KEY) ?? "[]") as number[];
        } catch {
          notified = [];
        }
        const hit = res.orders.find(
          (order) => order.status === "approved" && !notified.includes(order.id),
        );
        if (hit) {
          localStorage.setItem(NOTIFIED_KEY, JSON.stringify([...notified, hit.id]));
          setDeal(hit);
          setConfetti((value) => value + 1);
          setBanner(`🎉 卖家已同意你的申请，取货密码 ${hit.pickupCode}`);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, stats]);

  const ensureLogin = (action: () => void) => {
    if (!user) {
      setAuthMode("login");
      setShowAuth(true);
      toast.info("登录后才能继续操作");
      return;
    }
    action();
  };

  const toggleFavorite = (id: number) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    setReputation(null);
    toast.info("已退出登录");
    refreshStats();
  };

  const openMy = (tab: typeof myTab) => {
    setMyTab(tab);
    setShowMy(true);
  };

  const handleAuthSuccess = (nextUser: UserDTO) => {
    setUser(nextUser);
    refreshMe();
    refreshStats();
  };

  const statCards = [
    {
      label: "我的买入",
      value: user && stats ? String(stats.myBuys) : "—",
      icon: "🛍️",
      hint: user ? "已同意申请数" : "登录后查看",
    },
    {
      label: "我的卖出",
      value: user && stats ? String(stats.mySales) : "—",
      icon: "🤝",
      hint: user ? "已成交订单" : "登录后查看",
    },
    {
      label: "我的申请",
      value: user && stats ? String(stats.myApplications) : "—",
      icon: "📮",
      hint: user ? "待卖家处理" : "登录后查看",
    },
    {
      label: "我的碳减排",
      value: user && stats ? carbon(stats.myCarbon) : "—",
      icon: "🌱",
      hint: user ? "按售出类别累计" : "登录后查看",
    },
    {
      label: "全站总减排",
      value: stats ? carbon(stats.totalCarbon) : "—",
      icon: "🌍",
      hint: "所有已售商品合计",
    },
  ];

  return (
    <>
      <TopBar
        user={user}
        reputation={reputation}
        active="home"
        onOpenAuth={() => {
          setAuthMode("login");
          setShowAuth(true);
        }}
        onOpenMine={() => ensureLogin(() => openMy("applications"))}
        onLogout={logout}
        onOpenLeaderboard={() => setShowLeaderboard(true)}
        unread={
          stats
            ? stats.badges.applications +
              stats.badges.products +
              stats.badges.sold +
              stats.badges.purchases
            : 0
        }
      />

      {banner && (
        <div className="banner">
          <span>{banner}</span>
        </div>
      )}

      <main className="shell page-pad market-page">
        <header className="market-head">
          <div className="market-head-copy">
            <div className="eyebrow">
              <span className="live-dot" /> 校园闲置 · 每 5 秒刷新
            </div>
            <h1 className="market-title">
              闲置市场
              <PenguinMini onSay={(text) => toast.info(text)} />
            </h1>
            <p className="market-lead">
              <b>{site?.onSale ?? "—"}</b> 件在售 · <b>{site?.deals ?? "—"}</b> 笔已完成 · 累计减碳{" "}
              <b>{stats ? carbon(stats.totalCarbon) : "—"}</b>
              <span className="tiny"> · 默认按卖家信誉优先</span>
            </p>
          </div>
          <div className="market-actions">
            {user ? (
              <button
                className="btn btn-outline"
                onClick={() => openMy("applications")}
                data-fly-target="my"
              >
                我的管理
                {stats &&
                  stats.badges.applications + stats.badges.products + stats.badges.sold > 0 && (
                    <span className="badge-dot">
                      {stats.badges.applications + stats.badges.products + stats.badges.sold}
                    </span>
                  )}
              </button>
            ) : (
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setAuthMode("login");
                  setShowAuth(true);
                }}
              >
                登录后管理交易
              </button>
            )}
            <Link href="/intro" className="btn btn-ghost">
              新手指南
            </Link>
            <button
              className="btn btn-primary"
              onClick={() =>
                ensureLogin(() => {
                  setPublishMode("single");
                  setShowPublish(true);
                })
              }
            >
              ＋ 发布闲置
            </button>
          </div>
        </header>

        {user && stats && stats.badges.products > 0 && (
          <div className="seller-alert">
            <span>
              📨 你有 <b>{stats.badges.products}</b> 条购买申请待处理，及时回复能提升成交率
            </span>
            <button className="link-btn" onClick={() => openMy("products")}>
              去处理 →
            </button>
          </div>
        )}

        <div className="market-layout">
          <div className="market-main">
            <Filters
              value={filters}
              onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
              onBulk={() => {
                ensureLogin(() => {
                  setPublishMode("bulk");
                  setShowPublish(true);
                });
              }}
              favoriteCount={favorites.length}
              onOpenFavorites={() => {
                if (user) openMy("favorites");
                else setShowGuestFav(true);
              }}
              total={products.length}
            />

            {!aiConfigured && (
              <div
                className="warn-box"
                style={{ marginBottom: 18, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}
              >
                <span>🤖 AI 智能识别还没配置密钥。</span>
                <Link href="/monitor#ai" style={{ color: "var(--brand)", fontWeight: 600 }}>
                  去监控面板配置 DeepSeek API →
                </Link>
                <span className="tiny">未配置时会自动降级为手动填写，不影响发布。</span>
              </div>
            )}

            {(filters.q ||
              filters.category !== "全部" ||
              filters.minPrice !== undefined ||
              filters.maxPrice !== undefined) && (
              <div className="search-summary">
                <span>
                  找到 <b>{products.length}</b> 件
                  {filters.q ? `与“${filters.q}”相关的` : ""}闲置
                  {filters.category !== "全部" ? ` · ${filters.category}` : ""}
                  {filters.minPrice !== undefined || filters.maxPrice !== undefined
                    ? ` · ¥${filters.minPrice ?? 0}–${filters.maxPrice ?? "不限"}`
                    : ""}
                </span>
                <button className="link-btn" onClick={() => setFilters({ ...DEFAULT_FILTERS })}>
                  清除搜索
                </button>
              </div>
            )}

            {loading && products.length === 0 ? (
              <Spinner text="正在加载校园好物…" />
            ) : products.length === 0 ? (
              <>
                <Empty
                  emoji="🔍"
                  title="没有找到符合条件的商品"
                  desc="换个关键词或分类试试，也可以发布自己的闲置"
                />
                <div style={{ textAlign: "center", marginTop: 14 }}>
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => setFilters({ ...DEFAULT_FILTERS })}
                  >
                    清空筛选条件
                  </button>
                </div>
              </>
            ) : (
              <div className="grid">
                {products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    favorite={favorites.includes(product.id)}
                    viewerId={user?.id}
                    onToggleFavorite={toggleFavorite}
                  />
                ))}
              </div>
            )}
          </div>

          <aside className="market-side">
            <div className="panel side-panel">
              <div className="side-head">
                <span>📊 我的数据</span>
                {reputation && <RepBadge rep={reputation} showScore />}
              </div>
              {user ? (
                statCards.map((card) => (
                  <div className="side-stat" key={card.label}>
                    <span className="ico">{card.icon}</span>
                    <div style={{ minWidth: 0 }}>
                      <div className="label">{card.label}</div>
                      <div className="hint">{card.hint}</div>
                    </div>
                    <b>{card.value}</b>
                  </div>
                ))
              ) : (
                <div className="side-guest">
                  <p>登录后可以发布闲置、申请购买，并查看自己的买入 / 卖出 / 碳减排。</p>
                  <button
                    className="btn btn-primary btn-sm btn-block"
                    onClick={() => {
                      setAuthMode("login");
                      setShowAuth(true);
                    }}
                  >
                    登录 / 注册
                  </button>
                </div>
              )}
            </div>

            <div className="panel side-panel">
              <div className="side-head">
                <span>🏆 信誉排行榜</span>
                <button className="link-btn" onClick={() => setShowLeaderboard(true)}>
                  全部 →
                </button>
              </div>
              {leaders.length === 0 && <div className="tiny">正在统计…</div>}
              {leaders.map((rep, index) => (
                <div key={rep.id} className={`side-leader ${user?.id === rep.id ? "me" : ""}`}>
                  <span className={`rank ${index < 3 ? "top" : ""}`}>
                    {index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : index + 1}
                  </span>
                  <Avatar name={rep.username} size={26} />
                  <span className="side-leader-name">
                    {rep.username}
                    {user?.id === rep.id && <span className="tiny">（我）</span>}
                  </span>
                  <b className="leader-score">{rep.score}</b>
                </div>
              ))}
              <div className="tiny" style={{ marginTop: 10, lineHeight: 1.6 }}>
                信誉分 = 60 + 发布封顶 10 + 卖出 ×8 + 买入 ×4 + 笑脸 ×3 − 哭脸 ×5
              </div>
            </div>

            <div className="panel side-panel side-links">
              <Link href="/intro" className="side-link">
                <span className="ico">🧭</span>
                <div>
                  <b>第一次来？</b>
                  <div className="tiny">3 分钟了解发布、申请与评价</div>
                </div>
                <span className="arrow">→</span>
              </Link>
              <Link href="/monitor" className="side-link">
                <span className="ico">🩺</span>
                <div>
                  <b>服务健康</b>
                  <div className="tiny">每 5 秒真实检查一次 SQLite</div>
                </div>
                <span className="arrow">→</span>
              </Link>
            </div>
          </aside>
        </div>
      </main>

      <footer className="shell footer">
        <div>
          ♻️ 校园旧物回收市场 · Next.js 15 + React 19 + SQLite
          <div className="tiny" style={{ marginTop: 4 }}>
            数据每 5 秒自动刷新 · 图片存放在本地 uploads/ 目录
          </div>
        </div>
        <div className="footer-links">
          <Link href="/monitor">监控面板</Link>
          <Link href="/intro">项目介绍</Link>
          <Link href="/cover">封面</Link>
          <Link href="/monitor#ai">AI 配置</Link>
          <button className="link-btn" style={{ color: "inherit", fontSize: 12.5 }} onClick={() => setShowRules(true)}>
            信誉规则
          </button>
          <button
            className="link-btn"
            style={{ color: "inherit", fontSize: 12.5 }}
            onClick={() => setShowAdminClear(true)}
          >
            清除所有数据
          </button>
        </div>
      </footer>

      <MobileTabBar
        active="market"
        unread={
          stats
            ? stats.badges.applications + stats.badges.products + stats.badges.sold + stats.badges.purchases
            : 0
        }
        onPublish={() =>
          ensureLogin(() => {
            setPublishMode("single");
            setShowPublish(true);
          })
        }
        onMine={() => ensureLogin(() => openMy("applications"))}
      />
      <PenguinFloat />

      {showAuth && (
        <AuthModal
          initialMode={authMode}
          onClose={() => setShowAuth(false)}
          onSuccess={handleAuthSuccess}
        />
      )}

      {showPublish && (
        <PublishModal
          key={publishMode}
          initialMode={publishMode}
          onClose={() => setShowPublish(false)}
          onSaved={(message) => {
            toast.success(message);
            refreshProducts();
            refreshStats();
            refreshMe();
          }}
        />
      )}

      {showMy && user && (
        <MyPanel
          user={user}
          badges={stats?.badges ?? null}
          favorites={favorites}
          initialTab={myTab}
          onClose={() => setShowMy(false)}
          onRefreshStats={() => {
            refreshStats();
            refreshMe();
          }}
          onRefreshProducts={refreshProducts}
          onToggleFavorite={toggleFavorite}
        />
      )}

      {showGuestFav && (
        <FavoritesModal
          favorites={favorites}
          onToggle={toggleFavorite}
          onClose={() => setShowGuestFav(false)}
          onRequireLogin={() => {
            setShowGuestFav(false);
            setAuthMode("login");
            setShowAuth(true);
          }}
        />
      )}

      {showLeaderboard && (
        <LeaderboardModal
          currentUserId={user?.id}
          onClose={() => setShowLeaderboard(false)}
          onOpenRules={() => {
            setShowLeaderboard(false);
            setShowRules(true);
          }}
        />
      )}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      {showAdminClear && <AdminClearModal onClose={() => setShowAdminClear(false)} />}

      {deal && (
        <Modal
          title="🎉 成交啦！卖家已同意你的申请"
          subtitle={`「${deal.product.title}」· 数量 ${deal.deductQuantity ?? deal.quantity}`}
          onClose={() => setDeal(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setDeal(null)}>
                知道了
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  flyToMy(null, categoryMeta(deal.product.category).icon);
                  setDeal(null);
                  openMy("purchases");
                }}
              >
                查看我的购买
              </button>
            </>
          }
        >
          <div style={{ textAlign: "center", padding: "6px 0 14px" }}>
            <div style={{ fontSize: 54 }}>🐧🎊</div>
            <p style={{ marginTop: 10, color: "var(--text-2)", fontSize: 13.5 }}>
              请凭下面的取货密码与卖家当面交接，记得在「我的购买」里给卖家一个评价～
            </p>
            <div className="pickup" style={{ marginTop: 14, fontSize: 20, padding: "10px 22px" }}>
              取货密码 {deal.pickupCode ?? "----"}
            </div>
          </div>
          <div className="order-meta" style={{ justifyContent: "center" }}>
            <span>卖家：{deal.seller.username}</span>
            <span>合计：{money((deal.deductQuantity ?? deal.quantity) * deal.product.price)}</span>
            <span>时间：{timeAgo(deal.updatedAt)}</span>
          </div>
        </Modal>
      )}

      <Confetti trigger={confetti} />
      <EasterEgg />
    </>
  );
}

export default function Page() {
  return (
    <ToastProvider>
      <Home />
    </ToastProvider>
  );
}
