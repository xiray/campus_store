"use client";

import { useEffect, useRef, useState } from "react";
import { categoryMeta } from "@/lib/format";

export type FilterState = {
  category: string;
  q: string;
  status: string;
  sort: string;
  dir: string;
  minPrice?: number;
  maxPrice?: number;
};

export const DEFAULT_FILTERS: FilterState = {
  category: "全部",
  q: "",
  status: "on_sale",
  sort: "rep",
  dir: "desc",
};

const CATEGORIES = ["全部", "书本教材", "文具用品", "电子数码", "生活用品", "服装鞋帽", "运动器材", "其他"];

const SORTS = [
  { value: "rep", label: "信誉优先" },
  { value: "created", label: "发布时间" },
  { value: "title", label: "商品名称" },
  { value: "price", label: "价格" },
];

export default function Filters({
  value,
  onChange,
  onBulk,
  favoriteCount,
  onOpenFavorites,
  total,
}: {
  value: FilterState;
  onChange: (patch: Partial<FilterState>) => void;
  onBulk: () => void;
  favoriteCount: number;
  onOpenFavorites: () => void;
  total: number;
}) {
  const [minInput, setMinInput] = useState(value.minPrice?.toString() ?? "");
  const [maxInput, setMaxInput] = useState(value.maxPrice?.toString() ?? "");
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    setMinInput(value.minPrice?.toString() ?? "");
    setMaxInput(value.maxPrice?.toString() ?? "");
  }, [value.minPrice, value.maxPrice]);

  const applyPrice = () => {
    const min = minInput.trim() === "" ? undefined : Number(minInput);
    const max = maxInput.trim() === "" ? undefined : Number(maxInput);
    if (min !== undefined && (!Number.isFinite(min) || min < 0)) return;
    if (max !== undefined && (!Number.isFinite(max) || max < 0)) return;
    if (min !== undefined && max !== undefined && min > max) {
      onChange({ minPrice: max, maxPrice: min });
      setMinInput(String(max));
      setMaxInput(String(min));
      return;
    }
    onChange({ minPrice: min, maxPrice: max });
  };

  const reset = () => {
    setMinInput("");
    setMaxInput("");
    onChange({ ...DEFAULT_FILTERS, minPrice: undefined, maxPrice: undefined });
  };

  return (
    <div className="toolbar">
      <div className="filter-row">
        <div className="search-box">
          <span className="search-ico">🔍</span>
          <input
            ref={searchRef}
            className="input"
            placeholder="搜索商品名称或描述，按 / 快速聚焦"
            value={value.q}
            onChange={(event) => onChange({ q: event.target.value })}
          />
        </div>

        <select
          className="select"
          style={{ width: 128 }}
          value={value.sort}
          onChange={(event) => onChange({ sort: event.target.value })}
          aria-label="排序方式"
        >
          {SORTS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>

        <button
          className="icon-btn"
          title={value.dir === "desc" ? "当前：从高到低 / 从新到旧" : "当前：从低到高 / 从旧到新"}
          onClick={() => onChange({ dir: value.dir === "desc" ? "asc" : "desc" })}
        >
          {value.dir === "desc" ? "↓" : "↑"}
        </button>

        <button
          className="btn btn-outline"
          onClick={onOpenFavorites}
          title="查看本地收藏"
        >
          ♥ 收藏 {favoriteCount > 0 ? favoriteCount : ""}
        </button>

        <button className="btn btn-outline batch-btn" onClick={onBulk}>
          🧺 批量发布
        </button>
      </div>

      <div className="filter-row">
        <div className="chips">
          {CATEGORIES.map((category) => {
            const meta = category === "全部" ? null : categoryMeta(category);
            return (
              <button
                key={category}
                className={`chip ${value.category === category ? "active" : ""}`}
                onClick={() => onChange({ category })}
              >
                {meta ? `${meta.icon} ${category}` : "🏷️ 全部"}
              </button>
            );
          })}
        </div>
      </div>

      <div className="filter-row">
        <div className="chips">
          {[
            { value: "on_sale", label: "在售" },
            { value: "all", label: "全部" },
            { value: "sold", label: "已售" },
          ].map((item) => (
            <button
              key={item.value}
              className={`chip ${value.status === item.value ? "active" : ""}`}
              onClick={() => onChange({ status: item.value })}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="price-filter">
          <span className="tiny">价格</span>
          <input
            className="input"
            inputMode="numeric"
            placeholder="最低"
            value={minInput}
            onChange={(event) => setMinInput(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && applyPrice()}
          />
          <span className="tiny">—</span>
          <input
            className="input"
            inputMode="numeric"
            placeholder="最高"
            value={maxInput}
            onChange={(event) => setMaxInput(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && applyPrice()}
          />
          <button className="btn btn-outline btn-sm" onClick={applyPrice}>
            确定
          </button>
          <button className="btn btn-ghost btn-sm" onClick={reset}>
            重置
          </button>
        </div>

        <div className="tiny" style={{ marginLeft: "auto" }}>
          共 {total} 件商品 · 每 5 秒自动刷新
        </div>
      </div>
    </div>
  );
}
