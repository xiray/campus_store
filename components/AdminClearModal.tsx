"use client";

import { useState } from "react";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { postJSON } from "@/lib/client";

export default function AdminClearModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await postJSON("/api/admin/clear", { password });
      toast.success("数据已清空，页面即将刷新");
      window.setTimeout(() => window.location.reload(), 800);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "清空失败");
      setBusy(false);
    }
  };

  return (
    <Modal
      title="清除所有数据"
      subtitle="管理员操作 · 清空用户、商品、申请、留言和评价"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-danger" onClick={submit} disabled={busy}>
            {busy ? "正在清空…" : "确认清空"}
          </button>
        </>
      }
    >
      <div className="warn-box" style={{ marginBottom: 16 }}>
        此操作不可撤销：会删除全部账号、商品、购买申请、留言、评价与操作流水，但保留监控面板里的
        DeepSeek API 配置。默认管理员密码为 <span className="inline-code">123</span>。
      </div>
      <label className="label">管理员密码</label>
      <input
        className="input"
        type="password"
        value={password}
        autoFocus
        placeholder="请输入管理员密码"
        onChange={(event) => setPassword(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && submit()}
      />
    </Modal>
  );
}
