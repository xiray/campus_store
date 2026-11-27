"use client";

import Link from "next/link";
import { Avatar, RepBadge } from "@/components/Bits";
import { categoryMeta, conditionLabel, money, timeAgo } from "@/lib/format";
import type { ProductDTO } from "@/lib/types";

export default function ProductCard({
  product,
  favorite,
  viewerId,
  onToggleFavorite,
}: {
  product: ProductDTO;
  favorite: boolean;
  viewerId?: number;
  onToggleFavorite: (id: number) => void;
}) {
  const meta = categoryMeta(product.category);
  const isMine = viewerId === product.seller.id;
  return (
    <Link href={`/product/${product.id}`} className="product-card">
      <div
        className="product-media"
        style={{ background: `linear-gradient(150deg, ${meta.from}22, ${meta.to}3d)` }}
      >
        {product.imagePath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.imagePath} alt={product.title} loading="lazy" />
        ) : (
          <span className="product-emoji" aria-hidden>
            {meta.icon}
          </span>
        )}
        {product.status === "sold" && <span className="sold-ribbon">已售出</span>}
        <button
          className={`fav-btn ${favorite ? "active" : ""}`}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onToggleFavorite(product.id);
          }}
          title={favorite ? "取消收藏" : "收藏"}
          aria-label={favorite ? "取消收藏" : "收藏"}
        >
          {favorite ? "♥" : "♡"}
        </button>
      </div>

      <div className="product-body">
        <div className="product-title" title={product.title}>
          {product.title}
        </div>
        <div className="product-desc">{product.description || "卖家很懒，没有写描述～"}</div>

        <div className="price-row">
          <span className={`price ${product.price === 0 ? "free" : ""}`}>{money(product.price)}</span>
          <span className="tiny">剩 {product.quantity} 件</span>
        </div>

        <div className="product-meta">
          <span className="tag">
            {meta.icon} {product.category}
          </span>
          <span className="tag">{conditionLabel(product.condition)}</span>
          {product.commentCount ? <span className="tag">💬 {product.commentCount}</span> : null}
          {isMine && <span className="tag" style={{ color: "var(--brand)" }}>我的商品</span>}
          {isMine && (product.pendingCount ?? 0) > 0 && (
            <span className="tag" style={{ color: "var(--rose)" }}>
              📨 {product.pendingCount} 条待处理
            </span>
          )}
        </div>

        <div className="seller-row">
          <Avatar name={product.seller.username} size={22} />
          <span style={{ fontWeight: 600, color: "var(--text-2)" }}>{product.seller.username}</span>
          <RepBadge rep={product.seller} showScore={false} size="sm" />
          <span className="time">{timeAgo(product.createdAt)}</span>
        </div>
      </div>
    </Link>
  );
}
