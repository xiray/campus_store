"use client";

import { useState } from "react";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { postJSON } from "@/lib/client";
import type { UserDTO } from "@/lib/types";

type Mode = "login" | "register";

export default function AuthModal({
  initialMode = "login",
  onClose,
  onSuccess,
}: {
  initialMode?: Mode;
  onClose: () => void;
  onSuccess: (user: UserDTO) => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [username, setUsername] = useState("");
  const [className, setClassName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [keep, setKeep] = useState(true);
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    try {
      if (mode === "login") {
        const res = await postJSON<{ user: UserDTO }>("/api/auth/login", {
          username,
          password,
          keep,
        });
        toast.success(`欢迎回来，${res.user.username}！`);
        onSuccess(res.user);
        onClose();
      } else {
        if (password !== confirm) {
          toast.error("两次输入的密码不一致");
          return;
        }
        const res = await postJSON<{ user: UserDTO }>("/api/auth/register", {
          username,
          className,
          password,
          confirm,
        });
        toast.success(`注册成功，${res.user.username}，开始淘闲置吧！`);
        onSuccess(res.user);
        onClose();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "操作失败，请重试");
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (name: string) => {
    setMode("login");
    setUsername(name);
    setPassword("123456");
  };

  return (
    <Modal
      title={mode === "login" ? "登录校园旧物回收市场" : "注册新账号"}
      subtitle={mode === "login" ? "用昵称和密码继续你的闲置交易" : "昵称即身份，填写班级方便同学找到你"}
      onClose={onClose}
    >
      <div className="auth-hero">
        <span className="penguin">🐧</span>
        <div className="tiny" style={{ marginTop: 6 }}>
          {mode === "login" ? "旧物不旧，循环有光" : "加入低碳校园，从第一件闲置开始"}
        </div>
      </div>

      <form onSubmit={submit}>
        <div className="field">
          <label className="label">
            用户名 <span className="req">*</span>
          </label>
          <input
            className="input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="例如：张同学"
            maxLength={20}
            required
          />
        </div>

        {mode === "register" && (
          <div className="field">
            <label className="label">
              班级 <span className="req">*</span>
            </label>
            <input
              className="input"
              value={className}
              onChange={(event) => setClassName(event.target.value)}
              placeholder="例如：计算机 2301 班"
              maxLength={20}
              required
            />
          </div>
        )}

        <div className="field">
          <label className="label">
            密码 <span className="req">*</span>
          </label>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="至少 3 位"
            minLength={3}
            required
          />
        </div>

        {mode === "register" && (
          <div className="field">
            <label className="label">
              确认密码 <span className="req">*</span>
            </label>
            <input
              className="input"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="再输入一次"
              minLength={3}
              required
            />
          </div>
        )}

        {mode === "login" && (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              color: "var(--text-2)",
              marginBottom: 14,
              cursor: "pointer",
            }}
          >
            <input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} />
            保持登录（关闭浏览器后仍有效）
          </label>
        )}

        <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={loading}>
          {loading ? "处理中…" : mode === "login" ? "登录" : "注册并登录"}
        </button>
      </form>

      <div className="auth-switch">
        {mode === "login" ? (
          <>
            还没有账号？
            <button className="link-btn" onClick={() => setMode("register")}>
              立即注册
            </button>
          </>
        ) : (
          <>
            已经有账号？
            <button className="link-btn" onClick={() => setMode("login")}>
              去登录
            </button>
          </>
        )}
      </div>

      <div className="divider" />
      <div className="tiny" style={{ textAlign: "center", marginBottom: 8 }}>
        演示账号（密码均为 123456）
      </div>
      <div className="pill-row" style={{ justifyContent: "center" }}>
        {["张同学", "李同学", "王同学"].map((name) => (
          <button key={name} className="chip" type="button" onClick={() => fillDemo(name)}>
            {name}
          </button>
        ))}
      </div>
    </Modal>
  );
}
