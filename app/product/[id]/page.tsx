"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import TopBar from "@/components/TopBar";
import Modal from "@/components/Modal";
import AuthModal from "@/components/AuthModal";
import PublishModal from "@/components/PublishModal";
import SlideConfirm from "@/components/SlideConfirm";
import Confetti from "@/components/Confetti";
import ChatBox from "@/components/ChatBox";
import { PenguinFloat } from "@/components/Penguin";
import MobileTabBar from "@/components/MobileTabBar";
import { ToastProvider, useToast } from "@/components/Toast";
import { Avatar, Empty, RepBadge, Spinner, StatusPill } from "@/components/Bits";
import { api, del, patchJSON, postJSON } from "@/lib/client";
import { flyToMy } from "@/lib/fly";
import { categoryMeta, conditionLabel, formatTime, money, timeAgo } from "@/lib/format";
import type { CommentDTO, OrderDTO, ProductDTO, ReputationDTO, UserDTO } from "@/lib/types";

type DetailData = {
  product: ProductDTO;
  comments: CommentDTO[];
  orders: OrderDTO[];
  reviews: Array<{ type: string; createdAt: string; from: string }>;
  myReview: string | null;
  viewer: { id: number; username: string } | null;
};

const FAV_KEY = "campus-favorites";

function Detail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const productId = Number(params?.id);

  const [data, setData] = useState<DetailData | null>(null);
  const [me, setMe] = useState<UserDTO | null>(null);
  const [rep, setRep] = useState<ReputationDTO | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const draftRef = useRef("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [myReview, setMyReview] = useState<string | null>(null);

  const [showAuth, setShowAuth] = useState(false);
  const [showApply, setShowApply] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [confetti, setConfetti] = useState(0);
  const [pickup, setPickup] = useState<string | null>(null);
  const [openChat, setOpenChat] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api<DetailData>(`/api/products/${productId}`);
      setData(res);
      setMyReview(res.myReview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "商品加载失败");
    }
  }, [productId]);

  const loadMe = useCallback(async () => {
    try {
      const res = await api<{ user: UserDTO | null; reputation: ReputationDTO | null }>("/api/auth/me");
      setMe(res.user);
      setRep(res.reputation);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
    loadMe();
  }, [load, loadMe]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (!draftRef.current.trim()) load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      const list = raw ? (JSON.parse(raw) as number[]) : [];
      setFavorite(list.includes(productId));
    } catch {
      setFavorite(false);
    }
  }, [productId]);

  const toggleFavorite = () => {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      const list: number[] = raw ? JSON.parse(raw) : [];
      const next = list.includes(productId)
        ? list.filter((id) => id !== productId)
        : [...list, productId];
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
      setFavorite(next.includes(productId));
      toast.success(next.includes(productId) ? "已收藏，可在「我的收藏」查看" : "已取消收藏");
    } catch {
      toast.error("收藏失败，请检查浏览器存储权限");
    }
  };

  const sendComment = async () => {
    const content = draft.trim();
    if (!content) return;
    if (!data?.viewer) {
      setShowAuth(true);
      return;
    }
    setCommentBusy(true);
    try {
      const res = await api<{ comments: CommentDTO[] }>(`/api/products/${productId}`, {
        method: "POST",
        body: JSON.stringify({ content }),
      });
      setData((prev) => (prev ? { ...prev, comments: res.comments } : prev));
      setDraft("");
      toast.success("留言成功");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "留言失败");
    } finally {
      setCommentBusy(false);
    }
  };

  const rateSeller = async (type: "smile" | "frown") => {
    if (!data) return;
    if (!data.viewer) {
      setShowAuth(true);
      return;
    }
    try {
      await postJSON("/api/reviews", { toUserId: data.product.seller.id, type });
      setMyReview(type);
      toast.success(type === "smile" ? "已给卖家点亮笑脸 😊" : "已记录一次哭脸 😞");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "评价失败");
    }
  };

  const removeProduct = async () => {
    try {
      await del(`/api/products/${productId}`);
      toast.success("商品已删除");
      router.push("/");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  const copyPickupCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("取货密码已复制");
    } catch {
      toast.info(`取货密码：${code}`);
    }
  };

  if (error) {
    return (
      <>
        <TopBar user={me} reputation={rep} active="detail" onOpenAuth={() => setShowAuth(true)} />
        <main className="shell detail-wrap">
          <Empty emoji="🫥" title={error} desc="它可能已被发布者删除，去看点别的吧" />
          <div style={{ textAlign: "center", marginTop: 18 }}>
            <Link className="btn btn-primary" href="/">
              返回闲置市场
            </Link>
          </div>
        </main>
        <PenguinFloat />
      </>
    );
  }

  if (!data) {
    return (
      <>
        <TopBar user={me} reputation={rep} active="detail" onOpenAuth={() => setShowAuth(true)} />
        <main className="shell detail-wrap">
          <Spinner text="正在加载商品详情…" />
        </main>
        <PenguinFloat />
      </>
    );
  }

  const { product, comments, orders, reviews } = data;
  const meta = categoryMeta(product.category);
  const isOwner = me?.id === product.seller.id;
  const loggedIn = Boolean(me);

  return (
    <>
      <TopBar
        user={me}
        reputation={rep}
        active="detail"
        onOpenAuth={() => setShowAuth(true)}
        onOpenMine={() => router.push("/?mine=1")}
        onLogout={async () => {
          await api("/api/auth/logout", { method: "POST" }).catch(() => {});
          setMe(null);
          setRep(null);
          toast.info("已退出登录");
        }}
      />

      <main className="shell detail-wrap">
        <div className="breadcrumb">
          <Link href="/">闲置市场</Link>
          <span>›</span>
          <span>{product.category}</span>
          <span>›</span>
          <span style={{ color: "var(--text-2)" }}>{product.title}</span>
        </div>

        <div className="detail-layout">
          <div>
            <div
              className="detail-media"
              style={{ background: `linear-gradient(150deg, ${meta.from}22, ${meta.to}40)` }}
            >
              {product.imagePath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={product.imagePath} alt={product.title} />
              ) : (
                <span className="product-emoji" aria-hidden>
                  {meta.icon}
                </span>
              )}
              {product.status === "sold" && <span className="sold-ribbon">已售出</span>}
            </div>
          </div>

          <div>
            <div className="detail-card">
              <div className="pill-row">
                <span className="tag">
                  {meta.icon} {product.category}
                </span>
                <span className="tag">{conditionLabel(product.condition)}</span>
                {product.status === "sold" ? (
                  <span className="status-pill rejected">已售出</span>
                ) : (
                  <span className="status-pill approved">在售</span>
                )}
                <span className="tiny" style={{ marginLeft: "auto" }}>
                  发布于 {formatTime(product.createdAt)}
                </span>
              </div>

              <h1 className="detail-title" style={{ marginTop: 12 }}>
                {product.title}
              </h1>

              <div className={`detail-price ${product.price === 0 ? "free" : ""}`}>
                {money(product.price)}
                <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-3)", marginLeft: 10 }}>
                  剩余 {product.quantity} 件
                </span>
              </div>

              <div className="spec-grid">
                <div className="spec">
                  <span>联系方式</span>
                  {product.contact}
                </div>
                <div className="spec">
                  <span>卖家</span>
                  {product.seller.username}（{product.seller.className || "未填写班级"}）
                </div>
                <div className="spec">
                  <span>库存</span>
                  {product.quantity} 件
                </div>
                <div className="spec">
                  <span>留言数</span>
                  {product.commentCount ?? 0} 条 · 实时更新
                </div>
              </div>

              <p style={{ marginTop: 16, color: "var(--text-2)", fontSize: 13.5, whiteSpace: "pre-wrap" }}>
                {product.description || "卖家还没有填写描述。"}
              </p>

              <div className="seller-card">
                <Avatar name={product.seller.username} size={44} />
                <div>
                  <div className="name">
                    {product.seller.username}
                    <span style={{ marginLeft: 8 }}>
                      <RepBadge rep={product.seller} />
                    </span>
                  </div>
                  <div className="tiny">
                    {product.seller.className} · 卖出 {product.seller.stats.sold} 件 · 好评{" "}
                    {product.seller.stats.smiles} · 差评 {product.seller.stats.frowns}
                  </div>
                  {reviews.length > 0 && (
                    <div className="review-list">
                      {reviews.map((review, index) => (
                        <span className="review-pill" key={index}>
                          {review.type === "smile" ? "😊" : "😞"} {review.from}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {loggedIn && !isOwner && (
                <div className="row" style={{ marginTop: 12, alignItems: "center" }}>
                  <span className="tiny">评价卖家：</span>
                  <button
                    className={`chip ${myReview === "smile" ? "active" : ""}`}
                    onClick={() => !myReview && rateSeller("smile")}
                    disabled={Boolean(myReview)}
                  >
                    😊 笑脸
                  </button>
                  <button
                    className={`chip ${myReview === "frown" ? "active" : ""}`}
                    onClick={() => !myReview && rateSeller("frown")}
                    disabled={Boolean(myReview)}
                  >
                    😞 哭脸
                  </button>
                  {myReview && <span className="tiny">已评价，不能修改</span>}
                </div>
              )}

              <div className="divider" />

              <div className="order-actions">
                {isOwner ? (
                  <>
                    <button className="btn btn-outline" onClick={() => setShowEdit(true)}>
                      ✏️ 编辑商品
                    </button>
                    <button className="btn btn-ghost" onClick={() => setShowDelete(true)}>
                      删除商品
                    </button>
                    <span className="tiny" style={{ marginLeft: "auto" }}>
                      只有发布者本人能看到编辑和删除
                    </span>
                  </>
                ) : (
                  <>
                    <button
                      className="btn btn-primary btn-lg"
                      disabled={product.status !== "on_sale" || product.quantity < 1}
                      onClick={() => {
                        if (!loggedIn) {
                          setShowAuth(true);
                          toast.info("登录后才能申请购买");
                          return;
                        }
                        setShowApply(true);
                      }}
                    >
                      {product.status === "on_sale" ? "申请购买" : "已售出"}
                    </button>
                    <button className="btn btn-outline" onClick={toggleFavorite}>
                      {favorite ? "♥ 已收藏" : "♡ 收藏"}
                    </button>
                  </>
                )}
              </div>
            </div>

            {isOwner && (
              <div className="panel">
                <div className="panel-title">
                  📨 收到的购买申请
                  <span className="count-pill">
                    {orders.filter((order) => order.status === "pending").length} 待处理 / {orders.length}
                  </span>
                </div>
                {orders.length === 0 ? (
                  <div className="tiny">还没有人申请，分享给同学看看吧～</div>
                ) : (
                  [...orders]
                    .sort((a, b) => {
                      const weight = (status: string) =>
                        status === "pending" ? 0 : status === "approved" ? 1 : 2;
                      return (
                        weight(a.status) - weight(b.status) ||
                        Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
                      );
                    })
                    .map((order) => (
                      <OwnerOrderCard
                        key={order.id}
                        order={order}
                        currentUserId={me!.id}
                        onChanged={load}
                        onApproved={(code) => {
                          setPickup(code);
                          setConfetti((value) => value + 1);
                          load();
                        }}
                        openChat={openChat === order.id}
                        onToggleChat={() => setOpenChat((prev) => (prev === order.id ? null : order.id))}
                      />
                    ))
                )}
              </div>
            )}

            {!isOwner && loggedIn && orders.length > 0 && (
              <div className="panel">
                <div className="panel-title">
                  📮 我的申请
                  <span className="count-pill">{orders.length}</span>
                </div>
                {orders.map((order) => (
                  <div key={order.id} className="order-card">
                    <div className="order-head">
                      <StatusPill status={order.status} />
                      {order.pickupCode && (
                        <button
                          className="pickup"
                          style={{ cursor: "pointer" }}
                          onClick={() => copyPickupCode(order.pickupCode!)}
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
                      <span>数量 {order.deductQuantity ?? order.quantity} 件</span>
                      <span>合计 {money((order.deductQuantity ?? order.quantity) * product.price)}</span>
                      <span>联系方式：{order.contact}</span>
                    </div>
                    {order.message && <div className="tiny" style={{ marginTop: 6 }}>留言：{order.message}</div>}
                    <div className="order-actions">
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => setOpenChat((prev) => (prev === order.id ? null : order.id))}
                      >
                        💬 与卖家对话 {order.unread > 0 && <span className="badge-dot">{order.unread}</span>}
                      </button>
                      {order.status === "rejected" && (
                        <button className="btn btn-primary btn-sm" onClick={() => setShowApply(true)}>
                          重新申请
                        </button>
                      )}
                    </div>
                    {openChat === order.id && (
                      <ChatBox orderId={order.id} currentUserId={me!.id} onSent={load} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">
            💬 商品留言
            <span className="count-pill">{comments.length}</span>
            <span className="tiny" style={{ marginLeft: "auto" }}>
              公开可见 · 每 5 秒自动刷新
            </span>
          </div>
          {comments.length === 0 ? (
            <div className="tiny">还没有留言，有疑问就问一句吧～</div>
          ) : (
            <div className="comment-list">
              {comments.map((comment) => (
                <div className="comment" key={comment.id}>
                  <Avatar name={comment.user.username} size={32} />
                  <div className="comment-body">
                    <div className="comment-head">
                      <b>{comment.user.username}</b>
                      <span className="tiny">{comment.user.className}</span>
                      <span className="tiny" style={{ marginLeft: "auto" }}>
                        {timeAgo(comment.createdAt)}
                      </span>
                    </div>
                    <div className="comment-content">{comment.content}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="comment-form">
            <textarea
              className="textarea"
              value={draft}
              maxLength={200}
              placeholder={
                loggedIn ? "写下你的问题或交接说明（输入草稿时会暂停自动刷新）" : "登录后即可留言"
              }
              onChange={(event) => setDraft(event.target.value)}
              disabled={!loggedIn}
            />
            <button
              className="btn btn-primary"
              onClick={loggedIn ? sendComment : () => setShowAuth(true)}
              disabled={commentBusy || (loggedIn && !draft.trim())}
            >
              {loggedIn ? "发送留言" : "登录后留言"}
            </button>
          </div>
        </div>
      </main>

      <MobileTabBar active="market" />
      <PenguinFloat />

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={() => {
            loadMe();
            load();
          }}
        />
      )}

      {showApply && (
        <ApplyModal
          product={product}
          onClose={() => setShowApply(false)}
          onDone={() => {
            load();
            loadMe();
          }}
        />
      )}

      {showEdit && (
        <PublishModal
          product={product}
          onClose={() => setShowEdit(false)}
          onSaved={(message) => {
            toast.success(message);
            load();
          }}
        />
      )}

      {showDelete && (
        <Modal
          title="确认删除商品？"
          subtitle="删除后商品不再展示，历史购买申请会显示“商品已删除”"
          onClose={() => setShowDelete(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setShowDelete(false)}>
                取消
              </button>
              <button className="btn btn-danger" onClick={removeProduct}>
                删除商品
              </button>
            </>
          }
        >
          <div className="warn-box">
            商品「{product.title}」将被隐藏。已发布的留言和申请不会消失，但你不能再处理新的申请。
          </div>
        </Modal>
      )}

      {pickup && (
        <Modal
          title="🎉 成交成功！"
          subtitle="库存已扣减，记得和买家约定交接时间"
          onClose={() => setPickup(null)}
          footer={
            <button className="btn btn-primary" onClick={() => setPickup(null)}>
              太好了
            </button>
          }
        >
          <div style={{ textAlign: "center", padding: "10px 0" }}>
            <div style={{ fontSize: 54 }}>🐧🎉</div>
            <p style={{ marginTop: 10, color: "var(--text-2)", fontSize: 13.5 }}>
              已生成取货密码，也可以把密码当面告诉买家：
            </p>
            <div className="pickup" style={{ marginTop: 14, fontSize: 22, padding: "10px 24px" }}>
              取货密码 {pickup}
            </div>
          </div>
        </Modal>
      )}

      <Confetti trigger={confetti} />
    </>
  );
}

function OwnerOrderCard({
  order,
  currentUserId,
  onChanged,
  onApproved,
  openChat,
  onToggleChat,
}: {
  order: OrderDTO;
  currentUserId: number;
  onChanged: () => void;
  onApproved: (code: string) => void;
  openChat: boolean;
  onToggleChat: () => void;
}) {
  const toast = useToast();
  const [deduct, setDeduct] = useState(String(order.quantity));
  const [busy, setBusy] = useState(false);

  const handle = async (action: "approve" | "reject"): Promise<boolean> => {
    setBusy(true);
    try {
      if (action === "approve") {
        const res = await patchJSON<{ pickupCode: string }>(`/api/orders/${order.id}`, {
          action,
          deductQuantity: Number(deduct),
        });
        toast.success(`已同意申请，取货密码 ${res.pickupCode}`);
        onApproved(res.pickupCode);
      } else {
        await patchJSON(`/api/orders/${order.id}`, { action });
        toast.info("已拒绝该申请，买家可以重新提交");
        onChanged();
      }
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "处理失败");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="order-card">
      <div className="order-head">
        <Avatar name={order.buyer.username} size={30} />
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <b style={{ fontSize: 14 }}>{order.buyer.username}</b>
            <RepBadge rep={order.buyer} />
            <span className="tiny">{order.buyer.className}</span>
            <StatusPill status={order.status} />
          </div>
          <div className="tiny" style={{ marginTop: 2 }}>
            申请 {order.quantity} 件 · 信用 {order.buyer.stats.smiles} 好评 / {order.buyer.stats.frowns} 差评
          </div>
        </div>
        <span className="tiny" style={{ marginLeft: "auto" }}>
          {timeAgo(order.createdAt)}
        </span>
      </div>

      <div className="order-meta">
        <span>联系方式：{order.contact}</span>
        <span>单价 {money(order.product.price)}</span>
        <span>提交于 {formatTime(order.createdAt)}</span>
      </div>
      {order.message && <div className="tiny" style={{ marginTop: 6 }}>买家留言：{order.message}</div>}

      {order.status === "pending" && (
        <div className="owner-deduct">
          <span className="tiny">扣减库存</span>
          <input
            className="input"
            style={{ width: 70, padding: "6px 8px", textAlign: "center" }}
            inputMode="numeric"
            value={deduct}
            onChange={(event) => setDeduct(event.target.value)}
          />
          <span className="tiny">最多扣减 {Math.min(order.quantity, order.product.quantity)} 件</span>
        </div>
      )}

      <div className="order-actions">
        {order.status !== "pending" && (
          <span className="tiny">
            {order.status === "approved" ? "已同意，取货密码已发送给买家" : "已拒绝"}
            {order.pickupCode ? ` · 密码 ${order.pickupCode}` : ""}
          </span>
        )}
        <button className="btn btn-outline btn-sm" style={{ marginLeft: "auto" }} onClick={onToggleChat}>
          💬 对话 {order.unread > 0 && <span className="badge-dot">{order.unread}</span>}
        </button>
      </div>

      {order.status === "pending" && (
        <div className="owner-sliders">
          <SlideConfirm
            tone="success"
            label="滑到右侧同意成交"
            doneLabel="已同意"
            disabled={busy}
            onConfirm={() => handle("approve")}
          />
          <SlideConfirm
            tone="danger"
            label="滑到右侧拒绝申请"
            doneLabel="已拒绝"
            disabled={busy}
            onConfirm={() => handle("reject")}
          />
        </div>
      )}

      {openChat && <ChatBox orderId={order.id} currentUserId={currentUserId} onSent={onChanged} />}
    </div>
  );
}

function ApplyModal({
  product,
  onClose,
  onDone,
}: {
  product: ProductDTO;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [quantity, setQuantity] = useState("1");
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<boolean> => {
    setBusy(true);
    try {
      await postJSON("/api/orders", {
        productId: product.id,
        quantity: Number(quantity),
        contact,
        message,
      });
      toast.success("申请已提交，等待卖家确认～");
      flyToMy(
        document.querySelector<HTMLElement>(".detail-media"),
        categoryMeta(product.category).icon,
      );
      onDone();
      onClose();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "提交失败");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="申请购买"
      subtitle={`「${product.title}」· 单价 ${money(product.price)} · 库存 ${product.quantity}`}
      onClose={onClose}
      footer={
        <div className="slide-confirm-footer">
          <SlideConfirm
            label="滑到右侧提交购买申请"
            doneLabel="申请已提交"
            tone="primary"
            disabled={busy || !contact.trim()}
            onConfirm={submit}
          />
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            取消
          </button>
        </div>
      }
    >
      <div className="grid2">
        <div className="field">
          <label className="label">购买数量</label>
          <input
            className="input"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          <div className="hint">最多 {product.quantity} 件，待批申请会累计校验</div>
        </div>
        <div className="field">
          <label className="label">
            联系方式 <span className="req">*</span>
          </label>
          <input
            className="input"
            value={contact}
            placeholder="微信 / QQ / 手机号"
            onChange={(event) => setContact(event.target.value)}
          />
        </div>
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <label className="label">申请留言</label>
        <textarea
          className="textarea"
          value={message}
          maxLength={200}
          placeholder="例如：明天中午可以在图书馆门口交接吗？"
          onChange={(event) => setMessage(event.target.value)}
        />
      </div>
      <div className="hint">
        提交后卖家会收到通知；被拒绝后可以调整数量重新申请。
      </div>
    </Modal>
  );
}

export default function Page() {
  return (
    <ToastProvider>
      <Detail />
    </ToastProvider>
  );
}
