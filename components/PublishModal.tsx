"use client";

import { useRef, useState } from "react";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { api, patchJSON, postJSON } from "@/lib/client";
import { carbon, money, CATEGORY_META } from "@/lib/format";
import { CARBON_FACTORS, CATEGORIES, type AiSuggestion } from "@/lib/constants";
import type { ProductDTO } from "@/lib/types";

type SingleForm = {
  title: string;
  category: string;
  price: string;
  quantity: string;
  contact: string;
  condition: number;
  description: string;
  imagePath: string | null;
};

type BulkItem = {
  key: number;
  title: string;
  category: string;
  price: string;
  imagePath: string | null;
};

type ImageInsight = { fileName: string; width: number; height: number; dominantColor: string };

async function inspectImage(file: File): Promise<{ width: number; height: number; color: string }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 20;
      canvas.height = 20;
      const ctx = canvas.getContext("2d");
      let color = "#9ca3af";
      if (ctx) {
        ctx.drawImage(img, 0, 0, 20, 20);
        const data = ctx.getImageData(0, 0, 20, 20).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n++;
        }
        if (n > 0) {
          const hex = (v: number) => Math.round(v / n).toString(16).padStart(2, "0");
          color = `#${hex(r)}${hex(g)}${hex(b)}`;
        }
      }
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight, color });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 0, height: 0, color: "#9ca3af" });
    };
    img.src = url;
  });
}

export default function PublishModal({
  product,
  initialMode = "single",
  onClose,
  onSaved,
}: {
  product?: ProductDTO;
  initialMode?: "single" | "bulk";
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const toast = useToast();
  const editing = Boolean(product);
  const [mode, setMode] = useState<"single" | "bulk">(initialMode);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiHint, setAiHint] = useState("");
  const [lastInsight, setLastInsight] = useState<ImageInsight | null>(null);
  const [form, setForm] = useState<SingleForm>({
    title: product?.title ?? "",
    category: product?.category ?? "其他",
    price: product ? String(product.price) : "",
    quantity: product ? String(product.quantity) : "1",
    contact: product?.contact ?? "",
    condition: product?.condition ?? 90,
    description: product?.description ?? "",
    imagePath: product?.imagePath ?? null,
  });
  const [bulkShared, setBulkShared] = useState({
    description: "",
    condition: 90,
    quantity: "1",
    contact: "",
  });
  const [bulkItems, setBulkItems] = useState<BulkItem[]>([
    { key: 1, title: "", category: "其他", price: "", imagePath: null },
  ]);
  const keyRef = useRef(2);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const uploadFile = async (
    file: File,
  ): Promise<{ url: string; insight: ImageInsight }> => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw new Error("仅支持 jpg / png / webp 图片");
    }
    if (file.size > 5 * 1024 * 1024) throw new Error("图片不能超过 5MB");
    const dims = await inspectImage(file);
    const formData = new FormData();
    formData.append("file", file);
    const res = await api<{ url: string }>("/api/upload", { method: "POST", body: formData });
    return {
      url: res.url,
      insight: {
        fileName: file.name,
        width: dims.width,
        height: dims.height,
        dominantColor: dims.color,
      },
    };
  };

  const recognize = async (key: string, insight: ImageInsight, overwrite = false) => {
    setAiBusy(key);
    try {
      const res = await postJSON<{ suggestion: AiSuggestion }>("/api/ai/recognize", {
        ...insight,
        hint: aiHint.trim() || undefined,
      });
      const s = res.suggestion;
      if (key === "single") {
        setForm((prev) => ({
          ...prev,
          title: overwrite ? s.title : prev.title || s.title,
          category: overwrite ? s.category : prev.title ? prev.category : s.category,
          price: overwrite ? String(s.price) : prev.price || String(s.price),
          condition: overwrite ? s.condition : prev.title ? prev.condition : s.condition,
          description: overwrite ? s.description : prev.description || s.description,
        }));
      } else {
        const itemKey = Number(key);
        setBulkItems((prev) =>
          prev.map((item) =>
            item.key === itemKey
              ? {
                  ...item,
                  title: item.title || s.title,
                  category: item.title ? item.category : s.category,
                  price: item.price || String(s.price),
                }
              : item,
          ),
        );
        setBulkShared((prev) =>
          prev.description || prev.condition !== 90
            ? prev
            : { ...prev, description: s.description, condition: s.condition },
        );
      }
      toast.success(overwrite ? "AI 已重新识别并覆盖表单" : "AI 已根据图片信息回填，可继续手动调整");
    } catch (error) {
      const message = error instanceof Error ? error.message : "AI 识别失败";
      toast.info(`${message}，已切换手动填写`);
    } finally {
      setAiBusy(null);
    }
  };

  const handleSingleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setAiBusy("single");
      const { url, insight } = await uploadFile(file);
      setLastInsight(insight);
      setForm((prev) => ({ ...prev, imagePath: url }));
      if (!editing) {
        await recognize("single", insight);
      } else {
        toast.success("图片已更新");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "上传失败");
    } finally {
      setAiBusy(null);
    }
  };

  const handleBulkFile = async (key: number, file: File | undefined) => {
    if (!file) return;
    try {
      setAiBusy(String(key));
      const { url, insight } = await uploadFile(file);
      setBulkItems((prev) =>
        prev.map((item) => (item.key === key ? { ...item, imagePath: url } : item)),
      );
      await recognize(String(key), insight);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "上传失败");
    } finally {
      setAiBusy(null);
    }
  };

  const submitSingle = async () => {
    if (!form.title.trim()) return toast.error("请填写商品名称");
    if (!form.contact.trim()) return toast.error("请填写联系方式");
    if (form.price === "" || Number(form.price) < 0) return toast.error("请填写正确的价格，0 表示免费赠送");
    setBusy(true);
    try {
      if (editing && product) {
        await patchJSON(`/api/products/${product.id}`, {
          title: form.title.trim(),
          category: form.category,
          price: Number(form.price),
          quantity: Number(form.quantity),
          contact: form.contact.trim(),
          condition: form.condition,
          description: form.description.trim(),
          imagePath: form.imagePath,
        });
        onSaved("商品信息已更新");
      } else {
        await postJSON("/api/products", {
          title: form.title.trim(),
          category: form.category,
          price: Number(form.price),
          quantity: Number(form.quantity),
          contact: form.contact.trim(),
          condition: form.condition,
          description: form.description.trim(),
          imagePath: form.imagePath,
        });
        onSaved("发布成功，等待同学来淘～");
      }
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "发布失败");
    } finally {
      setBusy(false);
    }
  };

  const submitBulk = async () => {
    if (bulkItems.some((item) => !item.title.trim())) return toast.error("请为每一件商品填写名称");
    if (bulkItems.some((item) => item.price === "" || Number(item.price) < 0)) {
      return toast.error("请为每一件商品填写正确的价格");
    }
    if (!bulkShared.contact.trim()) return toast.error("请填写联系方式");
    setBusy(true);
    try {
      const res = await postJSON<{ created: number }>("/api/products/bulk", {
        items: bulkItems.map((item) => ({
          title: item.title.trim(),
          category: item.category,
          price: Number(item.price),
          imagePath: item.imagePath,
        })),
        description: bulkShared.description.trim(),
        condition: bulkShared.condition,
        quantity: Number(bulkShared.quantity),
        contact: bulkShared.contact.trim(),
      });
      onSaved(`批量发布成功，共创建 ${res.created} 件商品`);
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "批量发布失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={editing ? "编辑商品" : "发布闲置"}
      subtitle={editing ? "修改后立即生效，仅发布者本人可编辑" : "把闲置交给需要的同学，顺便累计碳减排"}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="btn btn-primary"
            onClick={mode === "bulk" ? submitBulk : submitSingle}
            disabled={busy}
          >
            {busy ? "提交中…" : mode === "bulk" ? `发布 ${bulkItems.length} 件商品` : editing ? "保存修改" : "立即发布"}
          </button>
        </>
      }
    >
      {!editing && (
        <div className="tabs" style={{ marginBottom: 18 }}>
          <button className={`tab ${mode === "single" ? "active" : ""}`} onClick={() => setMode("single")}>
            单件发布
          </button>
          <button className={`tab ${mode === "bulk" ? "active" : ""}`} onClick={() => setMode("bulk")}>
            🧺 批量发布
          </button>
        </div>
      )}

      {mode === "single" ? (
        <>
          <div className="field">
            <span className="label">
              商品图片 <span className="ai-badge">AI 智能识别</span>
            </span>
            <input
              className="input"
              style={{ marginBottom: 8 }}
              value={aiHint}
              maxLength={60}
              placeholder="可选：补充品牌 / 型号 / 用途，AI 识别更准确"
              onChange={(event) => setAiHint(event.target.value)}
              disabled={aiBusy === "single"}
            />
            <label
              className={`upload-zone ${aiBusy === "single" ? "drag" : ""}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                handleSingleFile(event.dataTransfer.files?.[0]);
              }}
            >
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                ref={(el) => {
                  fileRefs.current.single = el;
                }}
                onChange={(event) => handleSingleFile(event.target.files?.[0] ?? undefined)}
              />
              {form.imagePath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={form.imagePath} alt="商品预览" className="upload-preview" />
              ) : (
                <span>
                  <span className="upload-emoji">{aiBusy === "single" ? "🤖" : "🖼️"}</span>
                  {aiBusy === "single" ? "AI 正在识别图片…" : "点击或拖拽上传图片（jpg / png / webp，≤ 5MB）"}
                </span>
              )}
            </label>
            <div className="hint">
              选图后会自动识别并回填名称、类别、价格、成色和描述；未配置 DeepSeek 密钥时自动降级为手动填写。
              {form.imagePath && lastInsight && (
                <button
                  className="link-btn"
                  type="button"
                  disabled={aiBusy === "single"}
                  onClick={() => recognize("single", lastInsight, true)}
                >
                  AI 重新识别
                </button>
              )}
              {form.imagePath && (
                <button
                  className="link-btn"
                  type="button"
                  onClick={() => {
                    setForm((prev) => ({ ...prev, imagePath: null }));
                    setLastInsight(null);
                  }}
                >
                  移除图片
                </button>
              )}
            </div>
          </div>

          <div className="field">
            <label className="label">
              商品名称 <span className="req">*</span>
            </label>
            <input
              className="input"
              value={form.title}
              maxLength={40}
              placeholder="例如：《高等数学》第七版 上下册"
              onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
            />
          </div>

          <div className="grid2">
            <div className="field">
              <label className="label">商品类别</label>
              <select
                className="select"
                value={form.category}
                onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value }))}
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_META[category].icon} {category}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label">联系方式 <span className="req">*</span></label>
              <input
                className="input"
                value={form.contact}
                maxLength={60}
                placeholder="微信 / QQ / 手机号"
                onChange={(event) => setForm((prev) => ({ ...prev, contact: event.target.value }))}
              />
            </div>
          </div>

          <div className="grid2">
            <div className="field">
              <label className="label">价格（元）</label>
              <input
                className="input"
                inputMode="decimal"
                value={form.price}
                placeholder="0 表示免费赠送"
                onChange={(event) => setForm((prev) => ({ ...prev, price: event.target.value }))}
              />
            </div>
            <div className="field">
              <label className="label">库存数量</label>
              <input
                className="input"
                inputMode="numeric"
                value={form.quantity}
                onChange={(event) => setForm((prev) => ({ ...prev, quantity: event.target.value }))}
              />
            </div>
          </div>

          <div className="field">
            <div className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
              <span className="label" style={{ marginBottom: 0 }}>
                新旧程度：{form.condition} 新
              </span>
              <span className="quick-chips">
                {[95, 80, 60].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`chip ${form.condition === value ? "active" : ""}`}
                    onClick={() => setForm((prev) => ({ ...prev, condition: value }))}
                  >
                    {value === 95 ? "95新" : value === 80 ? "8成新" : "6成新"}
                  </button>
                ))}
              </span>
            </div>
            <input
              className="range"
              type="range"
              min={50}
              max={100}
              step={5}
              value={form.condition}
              onChange={(event) => setForm((prev) => ({ ...prev, condition: Number(event.target.value) }))}
            />
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label className="label">商品描述</label>
            <textarea
              className="textarea"
              value={form.description}
              maxLength={1000}
              placeholder="写清楚使用情况、瑕疵、交接方式，更容易成交～"
              onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
            />
            {Number.isFinite(Number(form.price)) && form.category && (
              <div className="hint">
                预计碳减排约{" "}
                {carbon((CARBON_FACTORS[form.category] ?? 2) * Math.max(1, Number(form.quantity) || 1))}
                ，免费赠送也欢迎，环保最重要 🌱
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="step-list" style={{ marginBottom: 16 }}>
            <div className="step-item">
              <span className="step-num">1</span>
              每件商品独立填写图片、名称、类别和价格；描述、成色、库存与联系方式共享。
            </div>
            <div className="step-item">
              <span className="step-num">2</span>
              提交时并发创建全部商品，最多一次 12 件。
            </div>
          </div>

          {bulkItems.map((item, index) => (
            <div
              key={item.key}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 16,
                padding: 14,
                marginBottom: 12,
                background: "var(--surface-2)",
              }}
            >
              <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                <b style={{ fontSize: 13 }}>第 {index + 1} 件</b>
                {bulkItems.length > 1 && (
                  <button
                    className="link-btn"
                    onClick={() => setBulkItems((prev) => prev.filter((x) => x.key !== item.key))}
                  >
                    移除
                  </button>
                )}
              </div>

              <div className="row" style={{ marginTop: 10, alignItems: "flex-start" }}>
                <label
                  className="upload-zone"
                  style={{ width: 120, minHeight: 96, flex: "none", padding: 6 }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    handleBulkFile(item.key, event.dataTransfer.files?.[0]);
                  }}
                >
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => handleBulkFile(item.key, event.target.files?.[0])}
                  />
                  {item.imagePath ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imagePath} alt="" className="upload-preview" style={{ maxHeight: 82 }} />
                  ) : (
                    <span className="tiny">
                      {aiBusy === String(item.key) ? "🤖 识别中…" : "📷 上传图片"}
                    </span>
                  )}
                </label>

                <div style={{ flex: 1 }}>
                  <input
                    className="input"
                    placeholder="商品名称（必填）"
                    value={item.title}
                    maxLength={40}
                    onChange={(event) =>
                      setBulkItems((prev) =>
                        prev.map((x) => (x.key === item.key ? { ...x, title: event.target.value } : x)),
                      )
                    }
                  />
                  <div className="row" style={{ marginTop: 8 }}>
                    <select
                      className="select"
                      value={item.category}
                      onChange={(event) =>
                        setBulkItems((prev) =>
                          prev.map((x) =>
                            x.key === item.key ? { ...x, category: event.target.value } : x,
                          ),
                        )
                      }
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input"
                      inputMode="decimal"
                      placeholder="价格（元）"
                      value={item.price}
                      onChange={(event) =>
                        setBulkItems((prev) =>
                          prev.map((x) => (x.key === item.key ? { ...x, price: event.target.value } : x)),
                        )
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}

          <button
            className="btn btn-outline btn-block"
            onClick={() =>
              setBulkItems((prev) => [
                ...prev,
                { key: keyRef.current++, title: "", category: "其他", price: "", imagePath: null },
              ])
            }
            disabled={bulkItems.length >= 12}
            style={{ marginBottom: 18 }}
          >
            ＋ 再加一件商品 {bulkItems.length >= 12 ? "（已达上限）" : ""}
          </button>

          <div className="grid2">
            <div className="field">
              <label className="label">联系方式（共享）<span className="req">*</span></label>
              <input
                className="input"
                value={bulkShared.contact}
                placeholder="微信 / QQ / 手机号"
                onChange={(event) => setBulkShared((prev) => ({ ...prev, contact: event.target.value }))}
              />
            </div>
            <div className="field">
              <label className="label">库存数量（共享）</label>
              <input
                className="input"
                inputMode="numeric"
                value={bulkShared.quantity}
                onChange={(event) => setBulkShared((prev) => ({ ...prev, quantity: event.target.value }))}
              />
            </div>
          </div>

          <div className="field">
            <div className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
              <span className="label" style={{ marginBottom: 0 }}>
                成色（共享）：{bulkShared.condition} 新
              </span>
              <span className="quick-chips">
                {[95, 80, 60].map((value) => (
                  <button
                    key={value}
                    className={`chip ${bulkShared.condition === value ? "active" : ""}`}
                    onClick={() => setBulkShared((prev) => ({ ...prev, condition: value }))}
                  >
                    {value === 95 ? "95新" : value === 80 ? "8成新" : "6成新"}
                  </button>
                ))}
              </span>
            </div>
            <input
              className="range"
              type="range"
              min={50}
              max={100}
              step={5}
              value={bulkShared.condition}
              onChange={(event) =>
                setBulkShared((prev) => ({ ...prev, condition: Number(event.target.value) }))
              }
            />
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label className="label">商品描述（共享）</label>
            <textarea
              className="textarea"
              value={bulkShared.description}
              maxLength={1000}
              placeholder="这批闲置的整体情况、瑕疵说明、交接方式…"
              onChange={(event) => setBulkShared((prev) => ({ ...prev, description: event.target.value }))}
            />
            <div className="hint">合计 {bulkItems.length} 件，价格总计 {money(bulkItems.reduce((sum, item) => sum + (Number(item.price) || 0), 0))}</div>
          </div>
        </>
      )}
    </Modal>
  );
}
