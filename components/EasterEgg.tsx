"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { postJSON } from "@/lib/client";

const SEQUENCE = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "b",
  "a",
  "b",
  "a",
  "x",
  "y",
  "z",
];

export default function EasterEgg() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const progress = useRef(0);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key.toLowerCase() === SEQUENCE[progress.current].toLowerCase()) {
        progress.current += 1;
        if (progress.current === SEQUENCE.length) {
          progress.current = 0;
          setOpen(true);
        }
      } else {
        progress.current = event.key === SEQUENCE[0] ? 1 : 0;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await postJSON<{ cleared: number }>("/api/admin/checks/clear", { password });
      toast.success(`彩蛋触发成功，已清除 ${res.cleared} 条监控检查历史`);
      setOpen(false);
      setPassword("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "密码不正确");
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <Modal
      title="🎉 你发现了管理员彩蛋"
      subtitle="依次按 ↑↑↓↓←→←→ b a b a x y z 才能打开这里"
      onClose={() => setOpen(false)}
      footer={
        <>
          <button className="btn btn-ghost" onClick={() => setOpen(false)}>
            关闭
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? "验证中…" : "清除检查历史"}
          </button>
        </>
      }
    >
      <div className="warn-box" style={{ marginBottom: 14 }}>
        输入管理员密码后，会清空监控面板里的健康检查历史（只看检查记录，不影响商品、账号等业务数据）。
        默认密码为 <span className="inline-code">sasu2026</span>。
      </div>
      <label className="label">隐藏密码</label>
      <input
        className="input"
        type="password"
        autoFocus
        value={password}
        placeholder="请输入彩蛋密码"
        onChange={(event) => setPassword(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && submit()}
      />
    </Modal>
  );
}
