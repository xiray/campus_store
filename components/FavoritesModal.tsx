"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { Empty, Spinner } from "@/components/Bits";
import { useToast } from "@/components/Toast";
import { api } from "@/lib/client";
import { categoryMeta, money } from "@/lib/format";
import type { ProductDTO } from "@/lib/types";

export default function FavoritesModal({
  favorites,
  onToggle,
  onClose,
  onRequireLogin,
}: {
  favorites: number[];
  onToggle: (id: number) => void;
  onClose: () => void;
  onRequireLogin: () => void;
}) {
  const toast = useToast();
  const [products, setProducts] = useState<ProductDTO[] | null>(null);

  useEffect(() => {
    api<{ products: ProductDTO[] }>("/api/products?status=all&limit=300")
      .then((res) => setProducts(res.products))
      .catch(() => setProducts([]));
  }, []);

  const items = (products ?? []).filter((product) => favorites.includes(product.id));

  return (
    <Modal
      title="我的收藏"
      subtitle="收藏保存在当前浏览器，不需要登录也能查看"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            关闭
          </button>
          <button className="btn btn-primary" onClick={onRequireLogin}>
            登录同步管理
          </button>
        </>
      }
    >
      {products === null ? (
        <Spinner text="正在加载收藏…" />
      ) : items.length === 0 ? (
        <Empty emoji="♡" title="还没有收藏商品" desc="点击商品卡片右上角的爱心即可收藏" />
      ) : (
        items.map((product) => {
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
                  <Link
                    href={`/product/${product.id}`}
                    className="order-title"
                    onClick={onClose}
                    style={{ textDecoration: "none" }}
                  >
                    {product.title}
                  </Link>
                  <div className="order-meta">
                    <span className="price" style={{ fontSize: 16 }}>
                      {money(product.price)}
                    </span>
                    <span>卖家 {product.seller.username}</span>
                    <span>{product.status === "sold" ? "已售出" : `剩 ${product.quantity} 件`}</span>
                  </div>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    onToggle(product.id);
                    toast.success("已取消收藏");
                  }}
                >
                  取消收藏
                </button>
              </div>
            </div>
          );
        })
      )}
    </Modal>
  );
}
