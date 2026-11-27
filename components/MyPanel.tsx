"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Modal from "@/components/Modal";
import PublishModal from "@/components/PublishModal";
import ChatBox from "@/components/ChatBox";
import { Avatar, Empty, RepBadge, Spinner, StatusPill } from "@/components/Bits";
import { useToast } from "@/components/Toast";
import { api, del, postJSON } from "@/lib/client";
import { categoryMeta, conditionLabel, formatTime, money, timeAgo } from "@/lib/format";
import type { OrderDTO, ProductDTO, StatsDTO, UserDTO } from "@/lib/types";

type Tab = "applications" | "purchases" | "products" | "sold" | "favorites";

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "applications", label: "我的申请" },
  { key: "purchases", label: "我的购买" },
  { key: "products", label: "我的商品" },
  { key: "sold", label: "我的卖出" },
  { key: "favorites", label: "我的收藏" },
];

function OrderCard({
  order,
  role,
  currentUserId,
  reviewedIds,
  onReviewed,
  onChanged,
}: {
  order: OrderDTO;
  role: "buyer" | "seller";
  currentUserId: number;
  reviewedIds: number[];
  onReviewed: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [openChat, setOpenChat] = useState(false);
  const [rating, setRating] = useState(false);
  const other = role === "buyer" ? order.seller : order.buyer;
  const meta = categoryMeta(order.product.category);
  const amount = (order.deductQuantity ?? order.quantity) * order.product.price;

  const rate = async (type: "smile" | "frown") => {
    if (rating) return;
    setRating(true);
    try {
      await postJSON("/api/reviews", { toUserId: other.id, type });
      toast.success(type === "smile" ? "已送上笑脸 😊" : "已记录哭脸 😞");
      onReviewed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "评价失败");
    } finally {
      setRating(false);
    }
  };

  const copyCode = async () => {
    if (!order.pickupCode) return;
    try {
      await navigator.clipboard.writeText(order.pickupCode);
      toast.success("取货密码已复制");
    } catch {
      toast.info(`取货密码：${order.pickupCode}`);
    }
  };

  return (
    <div className="order-card">
      <div className="order-head">
        <Link
          href={`/product/${order.productId}`}
          className="order-title"
          style={{ textDecoration: "none" }}
        >
          {order.product.deleted ? "商品已删除" : order.product.title}
        </Link>
        <StatusPill status={order.status} />
        {order.pickupCode && (
          <button
            className="pickup"
            style={{ border: "1px dashed var(--brand-line)", cursor: "pointer" }}
            onClick={copyCode}
            title="点击复制取货密码"
          >
            取货密码 {order.pickupCode}
          </button>
        )}
        <span className="tiny" style={{ marginLeft: "auto" }}>
          {timeAgo(order.updatedAt)}
        </span>
      </div>

      <div className="order-meta">
        <span>
          {role === "seller" ? "买家" : "卖家"}：{other.username}
        </span>
        <RepBadge rep={other} size="sm" />
        <span>
          {order.status === "approved" ? "成交" : "申请"} {order.deductQuantity ?? order.quantity} 件
        </span>
        <span>单价 {money(order.product.price)}</span>
        {order.status === "approved" && <span>合计 {money(amount)}</span>}
        <span>联系方式：{order.contact || "未填写"}</span>
        <span>提交于 {formatTime(order.createdAt)}</span>
      </div>

      {order.message && (
        <div className="tiny" style={{ marginTop: 8, background: "var(--surface-2)", borderRadius: 10, padding: "8px 10px" }}>
          留言：{order.message}
        </div>
      )}

      {role === "buyer" && order.status === "approved" && order.buyerViewed === 0 && (
        <div className="tiny" style={{ marginTop: 8, color: "var(--brand)" }}>
          ✅ 卖家已同意。这条申请查看后会移入「我的购买」，取货密码也会保留。
        </div>
      )}

      <div className="order-actions">
        <button className="btn btn-outline btn-sm" onClick={() => setOpenChat((v) => !v)}>
          💬 对话 {order.unread > 0 && <span className="badge-dot">{order.unread}</span>}
        </button>
        {order.status === "approved" && !reviewedIds.includes(other.id) && (
          <>
            <button className="btn btn-outline btn-sm" onClick={() => rate("smile")} disabled={rating}>
              😊 给{role === "seller" ? "买家" : "卖家"}好评
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => rate("frown")} disabled={rating}>
              😞 给{role === "seller" ? "买家" : "卖家"}差评
            </button>
          </>
        )}
        {order.status === "approved" && reviewedIds.includes(other.id) && (
          <span className="tiny">已评价过这位{role === "seller" ? "买家" : "卖家"}</span>
        )}
        {role === "buyer" && order.status === "rejected" && !order.product.deleted && (
          <Link className="btn btn-outline btn-sm" href={`/product/${order.productId}`}>
            重新申请
          </Link>
        )}
        {role === "seller" && order.status === "pending" && (
          <Link className="btn btn-primary btn-sm" href={`/product/${order.productId}`}>
            去处理申请
          </Link>
        )}
        {order.product.deleted && <span className="tiny">商品已被卖家删除，历史申请仍保留</span>}
      </div>

      {openChat && <ChatBox orderId={order.id} currentUserId={currentUserId} onSent={onChanged} />}
    </div>
  );
}

export default function MyPanel({
  user,
  badges,
  favorites,
  initialTab = "applications",
  onClose,
  onRefreshStats,
  onRefreshProducts,
  onToggleFavorite,
}: {
  user: UserDTO;
  badges: StatsDTO["badges"] | null;
  favorites: number[];
  initialTab?: Tab;
  onClose: () => void;
  onRefreshStats: () => void;
  onRefreshProducts: () => void;
  onToggleFavorite: (id: number) => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [orders, setOrders] = useState<OrderDTO[] | null>(null);
  const [reviewedIds, setReviewedIds] = useState<number[]>([]);
  const [products, setProducts] = useState<ProductDTO[] | null>(null);
  const [favItems, setFavItems] = useState<ProductDTO[] | null>(null);
  const [editing, setEditing] = useState<ProductDTO | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const loadOrders = useCallback(
    async (scope: Tab) => {
      setLoading(true);
      try {
        const res = await api<{ orders: OrderDTO[]; reviewedIds: number[] }>(
          `/api/orders?scope=${scope}`,
        );
        setOrders(res.orders);
        setReviewedIds(res.reviewedIds);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "加载失败");
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ products: ProductDTO[] }>(
        `/api/products?sellerId=${user.id}&status=all&limit=200`,
      );
      setProducts(res.products);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [toast, user.id]);

  const loadFavorites = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ products: ProductDTO[] }>("/api/products?status=all&limit=300");
      setFavItems(res.products.filter((product) => favorites.includes(product.id)));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [favorites, toast]);

  const openTab = useCallback(
    (next: Tab) => {
      setTab(next);
      setOrders(null);
      setProducts(null);
      setFavItems(null);
      if (next === "products") {
        loadProducts();
      } else if (next === "favorites") {
        loadFavorites();
      } else if (next === "purchases") {
        // 先标记“已查看已同意的申请”，再加载购买记录，否则从成交弹窗直接进来会是空的
        setLoading(true);
        postJSON("/api/orders/seen", { scope: "applications" })
          .then(() => {
            onRefreshStats();
            return loadOrders("purchases");
          })
          .catch(() => loadOrders("purchases"));
      } else {
        loadOrders(next);
        postJSON("/api/orders/seen", { scope: next }).then(() => onRefreshStats()).catch(() => {});
      }
    },
    [loadFavorites, loadOrders, loadProducts, onRefreshStats],
  );

  useEffect(() => {
    openTab(initialTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const removeProduct = async (id: number) => {
    try {
      await del(`/api/products/${id}`);
      toast.success("商品已删除，历史申请会显示“商品已删除”");
      setConfirmId(null);
      loadProducts();
      onRefreshProducts();
      onRefreshStats();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    }
  };

  return (
    <>
      <Modal
        title="我的管理"
        subtitle={`${user.username}（${user.className}）· 申请、购买、在售、卖出与收藏都在这里`}
        size="lg"
        onClose={onClose}
      >
        <div className="tabs tabs-scroll" style={{ marginBottom: 16 }}>
          {TABS.map((item) => {
            const count =
              item.key === "favorites" ? favorites.length : (badges?.[item.key] ?? 0);
            return (
              <button
                key={item.key}
                className={`tab ${tab === item.key ? "active" : ""}`}
                onClick={() => openTab(item.key)}
              >
                {item.label}
                {count > 0 && <span className="badge-dot">{count}</span>}
              </button>
            );
          })}
        </div>

        {loading && !orders && !products && !favItems && <Spinner />}

        {(tab === "applications" || tab === "purchases" || tab === "sold") && orders && (
          <>
            {orders.length === 0 ? (
              <Empty
                emoji={tab === "sold" ? "🛍️" : "📮"}
                title={
                  tab === "applications"
                    ? "还没有进行中的申请"
                    : tab === "purchases"
                      ? "还没有已完成购买的记录"
                      : "还没有卖出记录"
                }
                desc={tab === "sold" ? "有同学申请并成交后，订单会出现在这里" : "去市场淘一件闲置，或发布自己的闲置吧"}
              />
            ) : (
              orders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  role={tab === "sold" ? "seller" : "buyer"}
                  currentUserId={user.id}
                  reviewedIds={reviewedIds}
                  onReviewed={() => {
                    setReviewedIds((prev) => [...prev, tab === "sold" ? order.buyer.id : order.seller.id]);
                    onRefreshStats();
                  }}
                  onChanged={() => loadOrders(tab)}
                />
              ))
            )}
          </>
        )}

        {tab === "products" && products && (
          <>
            {products.length === 0 ? (
              <Empty emoji="📦" title="还没有发布过商品" desc="发布第一件闲置，赚信誉分还能减碳" />
            ) : (
              products.map((product) => {
                const meta = categoryMeta(product.category);
                return (
                  <div key={product.id} className="order-card">
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      <div
                        style={{
                          width: 54,
                          height: 54,
                          borderRadius: 12,
                          background: `linear-gradient(140deg,${meta.from}33,${meta.to}55)`,
                          display: "grid",
                          placeItems: "center",
                          fontSize: 24,
                          flexShrink: 0,
                          overflow: "hidden",
                        }}
                      >
                        {product.imagePath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={product.imagePath}
                            alt=""
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        ) : (
                          meta.icon
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <Link href={`/product/${product.id}`} className="order-title">
                            {product.title}
                          </Link>
                          <span className={`status-pill ${product.status === "sold" ? "rejected" : "approved"}`}>
                            {product.status === "sold" ? "已售" : "在售"}
                          </span>
                          {(product.pendingCount ?? 0) > 0 && (
                            <span className="badge-dot" style={{ width: "auto", padding: "0 7px", borderRadius: 999 }}>
                              {product.pendingCount} 条待处理申请
                            </span>
                          )}
                        </div>
                        <div className="order-meta">
                          <span>{money(product.price)}</span>
                          <span>库存 {product.quantity}</span>
                          <span>{conditionLabel(product.condition)}</span>
                          <span>发布于 {timeAgo(product.createdAt)}</span>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        {(product.pendingCount ?? 0) > 0 && (
                          <Link className="btn btn-primary btn-sm" href={`/product/${product.id}`}>
                            处理 {product.pendingCount} 条申请
                          </Link>
                        )}
                        <button className="btn btn-outline btn-sm" onClick={() => setEditing(product)}>
                          编辑
                        </button>
                        {confirmId === product.id ? (
                          <>
                            <button className="btn btn-danger btn-sm" onClick={() => removeProduct(product.id)}>
                              确认删除
                            </button>
                            <button className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)}>
                              取消
                            </button>
                          </>
                        ) : (
                          <button className="btn btn-ghost btn-sm" onClick={() => setConfirmId(product.id)}>
                            删除
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {tab === "favorites" && favItems && (
          <>
            {favItems.length === 0 ? (
              <Empty emoji="♡" title="还没有收藏商品" desc="点击商品卡片右上角的爱心即可收藏" />
            ) : (
              favItems.map((product) => {
                const meta = categoryMeta(product.category);
                return (
                  <div key={product.id} className="order-card">
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      <div
                        style={{
                          width: 54,
                          height: 54,
                          borderRadius: 12,
                          background: `linear-gradient(140deg,${meta.from}33,${meta.to}55)`,
                          display: "grid",
                          placeItems: "center",
                          fontSize: 24,
                          flexShrink: 0,
                          overflow: "hidden",
                        }}
                      >
                        {product.imagePath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={product.imagePath}
                            alt=""
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        ) : (
                          meta.icon
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Link href={`/product/${product.id}`} className="order-title">
                          {product.title}
                        </Link>
                        <div className="order-meta">
                          <span className="price" style={{ fontSize: 16 }}>
                            {money(product.price)}
                          </span>
                          <span>卖家 {product.seller.username}</span>
                          <span>{product.category}</span>
                        </div>
                      </div>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          onToggleFavorite(product.id);
                          setFavItems((prev) => (prev ?? []).filter((item) => item.id !== product.id));
                        }}
                      >
                        取消收藏
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </Modal>

      {editing && (
        <PublishModal
          product={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            toast.success(message);
            loadProducts();
            onRefreshProducts();
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
