"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TopBar from "@/components/TopBar";
import AuthModal from "@/components/AuthModal";
import EasterEgg from "@/components/EasterEgg";
import { LineChart, PieChart } from "@/components/Charts";
import { PenguinFloat } from "@/components/Penguin";
import MobileTabBar from "@/components/MobileTabBar";
import { ToastProvider, useToast } from "@/components/Toast";
import { formatTime, shortTime } from "@/lib/format";
import { api, postJSON, putJSON } from "@/lib/client";
import type { MonitorStatusDTO, ReputationDTO, UserDTO } from "@/lib/types";

type MonUser = {
  id: number;
  username: string;
  className: string;
  createdAt: string;
  products: number;
  orders: number;
  sold: number;
  comments: number;
  score: number;
  level: { label: string; tone: string; icon: string };
};

type MonStats = {
  categories: Array<{ name: string; count: number }>;
  sold: number;
  onSale: number;
  registrations: Array<{ date: string; count: number }>;
  sales: Array<{ date: string; count: number }>;
  users: MonUser[];
  totalCarbon: number;
};

type OpsLog = {
  id: number;
  username: string;
  action: string;
  detail: string;
  createdAt: string;
};

type OpsPayload = { logs: OpsLog[]; total: number; users: string[]; actions: string[] };

const PIE_COLORS = ["#10b981", "#0ea5e9", "#f59e0b", "#8b5cf6", "#f43f5e", "#14b8a6", "#64748b"];

const TABS = [
  { key: "logs", label: "用户活动和日志" },
  { key: "products", label: "商品统计" },
  { key: "trends", label: "趋势分析" },
  { key: "users", label: "用户统计" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function Monitor() {
  const toast = useToast();
  const router = useRouter();
  const [status, setStatus] = useState<MonitorStatusDTO | null>(null);
  const [me, setMe] = useState<UserDTO | null>(null);
  const [rep, setRep] = useState<ReputationDTO | null>(null);
  const [tab, setTab] = useState<TabKey>("logs");
  const [ops, setOps] = useState<OpsPayload | null>(null);
  const [opsUser, setOpsUser] = useState("");
  const [opsAction, setOpsAction] = useState("");
  const [monStats, setMonStats] = useState<MonStats | null>(null);
  const [openLogs, setOpenLogs] = useState(true);
  const [openOps, setOpenOps] = useState(true);
  const [checkBusy, setCheckBusy] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [lastChecked, setLastChecked] = useState("");

  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://api.deepseek.com");
  const [model, setModel] = useState("deepseek-chat");
  const [keyMasked, setKeyMasked] = useState("");
  const [configured, setConfigured] = useState(false);
  const [settingsInit, setSettingsInit] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);

  const settingsRef = useRef(settingsInit);
  settingsRef.current = settingsInit;

  const loadStatus = useCallback(async () => {
    try {
      const res = await api<MonitorStatusDTO>("/api/monitor/status");
      setStatus(res);
      setLastChecked(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
      if (!settingsRef.current) {
        setBaseUrl(res.deepseek.baseUrl);
        setModel(res.deepseek.model);
        setKeyMasked(res.deepseek.keyMasked);
        setConfigured(res.deepseek.configured);
        setSettingsInit(true);
      }
    } catch {
      // 轮询失败静默
    }
  }, []);

  const loadMe = useCallback(async () => {
    try {
      const res = await api<{ user: UserDTO | null; reputation: ReputationDTO | null }>("/api/auth/me");
      setMe(res.user);
      setRep(res.reputation);
    } catch {
      // ignore
    }
  }, []);

  const loadOps = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: "80" });
      if (opsUser) params.set("user", opsUser);
      if (opsAction) params.set("action", opsAction);
      const res = await api<OpsPayload>(`/api/monitor/ops?${params.toString()}`);
      setOps(res);
    } catch {
      // ignore
    }
  }, [opsAction, opsUser]);

  const loadMonStats = useCallback(async () => {
    try {
      const res = await api<MonStats>("/api/monitor/stats");
      setMonStats(res);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadMe();
    loadStatus();
  }, [loadMe, loadStatus]);

  useEffect(() => {
    const timer = window.setInterval(loadStatus, 5000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  useEffect(() => {
    if (tab !== "logs") return;
    loadOps();
    const timer = window.setInterval(loadOps, 10000);
    return () => window.clearInterval(timer);
  }, [tab, loadOps]);

  useEffect(() => {
    if (tab === "logs") return;
    loadMonStats();
    const timer = window.setInterval(loadMonStats, 30000);
    return () => window.clearInterval(timer);
  }, [tab, loadMonStats]);

  const manualCheck = async () => {
    setCheckBusy(true);
    try {
      const res = await api<MonitorStatusDTO>("/api/monitor/status", { method: "POST" });
      setStatus(res);
      setLastChecked(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
      toast.success(`检查完成：${res.latest.ok ? "服务正常" : "服务异常"}，延迟 ${res.latest.latencyMs} ms`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "检查失败");
    } finally {
      setCheckBusy(false);
    }
  };

  const saveSettings = async (clearKey = false) => {
    if (!me) {
      setShowAuth(true);
      toast.info("登录后才能修改 AI 配置");
      return;
    }
    setSaveBusy(true);
    try {
      const body: Record<string, unknown> = { baseUrl, model };
      if (clearKey) body.clearKey = true;
      else if (apiKey.trim()) body.apiKey = apiKey.trim();
      const res = await putJSON<{ deepseek: MonitorStatusDTO["deepseek"] }>(
        "/api/monitor/settings",
        body,
      );
      setBaseUrl(res.deepseek.baseUrl);
      setModel(res.deepseek.model);
      setKeyMasked(res.deepseek.keyMasked);
      setConfigured(res.deepseek.configured);
      setApiKey("");
      toast.success(clearKey ? "已清除 API Key" : "DeepSeek 配置已保存");
      loadStatus();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaveBusy(false);
    }
  };

  const testSettings = async () => {
    if (!me) {
      setShowAuth(true);
      toast.info("登录后才能测试连接");
      return;
    }
    setTestBusy(true);
    try {
      const res = await postJSON<{ latencyMs: number; model: string }>("/api/monitor/settings/test", {});
      toast.success(`连接成功！模型 ${res.model}，耗时 ${res.latencyMs} ms`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "连接失败");
    } finally {
      setTestBusy(false);
    }
  };

  const cards = useMemo(() => {
    if (!status) return [];
    const { latest, totalChecks, onlineRate, avgLatency } = status;
    return [
      {
        label: "服务状态",
        value: latest.ok ? "运行正常" : "服务异常",
        sub: `最近检查 ${shortTime(latest.at)}`,
        icon: latest.ok ? "🟢" : "🔴",
        tone: latest.ok ? "ok" : "warn",
      },
      {
        label: "检查次数",
        value: String(totalChecks),
        sub: "每 5 秒真实检查一次 SQLite",
        icon: "🔁",
        tone: "",
      },
      {
        label: "在线率",
        value: `${(onlineRate * 100).toFixed(1)}%`,
        sub: `${status.history.filter((item) => item.ok).length}/${status.history.length}（最近 20 次）`,
        icon: "📶",
        tone: onlineRate >= 0.99 ? "ok" : "warn",
      },
      {
        label: "当前延迟 / 平均",
        value: `${latest.latencyMs} ms`,
        sub: `平均 ${avgLatency} ms`,
        icon: "⚡",
        tone: latest.latencyMs < 50 ? "ok" : "warn",
      },
      {
        label: "上传商品数",
        value: String(latest.counts.products),
        sub: "未删除的商品",
        icon: "📦",
        tone: "",
      },
      {
        label: "购买申请数",
        value: String(latest.counts.pending + latest.counts.approved + latest.counts.rejected),
        sub: `待处理 ${latest.counts.pending} · 已同意 ${latest.counts.approved} · 已拒绝 ${latest.counts.rejected}`,
        icon: "📮",
        tone: "",
      },
      {
        label: "留言数",
        value: String(latest.counts.comments),
        sub: "商品公开留言",
        icon: "💬",
        tone: "",
      },
      {
        label: "注册用户数",
        value: String(latest.counts.users),
        sub: "校园里的低碳同学",
        icon: "👥",
        tone: "",
      },
    ];
  }, [status]);

  const latencyMax = Math.max(10, ...(status?.history.map((item) => item.latencyMs) ?? [0]));

  const categoryData = useMemo(
    () =>
      (monStats?.categories ?? []).map((item, index) => ({
        label: item.name,
        value: item.count,
        color: PIE_COLORS[index % PIE_COLORS.length],
      })),
    [monStats],
  );

  const statusData = useMemo(
    () => [
      { label: "已售出", value: monStats?.sold ?? 0, color: "#f59e0b" },
      { label: "在售", value: monStats?.onSale ?? 0, color: "#10b981" },
    ],
    [monStats],
  );

  const trendLabels = monStats?.registrations.map((item) => item.date) ?? [];

  return (
    <>
      <TopBar
        user={me}
        reputation={rep}
        active="monitor"
        onOpenAuth={() => setShowAuth(true)}
        onOpenMine={() => router.push("/?mine=1")}
        onLogout={async () => {
          await api("/api/auth/logout", { method: "POST" }).catch(() => {});
          setMe(null);
          setRep(null);
          toast.info("已退出登录");
        }}
      />

      <main className="shell page-pad">
        <div className="monitor-hero">
          <div>
            <div className="monitor-title">
              <span className="live-dot" />
              实时监控面板
              <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-3)" }}>
                每 5 秒检查一次
              </span>
            </div>
            <div className="section-sub" style={{ marginTop: 6 }}>
              每次检查都会真实查询一次 SQLite 并计时；检查历史保存在进程内存中，重启后归零。
              最近刷新：{lastChecked || "—"} · 服务时间 {status ? formatTime(status.serverTime) : "—"}
            </div>
          </div>
          <div className="pill-row">
            <button className="btn btn-outline" onClick={manualCheck} disabled={checkBusy}>
              {checkBusy ? "检查中…" : "🩺 立即检查"}
            </button>
            <Link href="/" className="btn btn-ghost">
              返回市场
            </Link>
          </div>
        </div>

        <div className="cards-8">
          {cards.length === 0
            ? Array.from({ length: 8 }).map((_, index) => (
                <div className="status-card" key={index}>
                  <div className="sc-label">加载中…</div>
                  <div className="sc-value">—</div>
                </div>
              ))
            : cards.map((card) => (
                <div className={`status-card ${card.tone}`} key={card.label}>
                  <div className="sc-label">
                    <span className="live-dot" style={{ width: 6, height: 6 }} />
                    {card.label}
                  </div>
                  <div className="sc-value">{card.value}</div>
                  <div className="sc-sub">{card.sub}</div>
                  <span className="sc-icon">{card.icon}</span>
                </div>
              ))}
        </div>

        <div className="latency-panel">
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
            <b style={{ fontSize: 14 }}>最近 20 次健康检查响应时间</b>
            <span className="tiny">当前 {status?.latest.latencyMs ?? "—"} ms · 平均 {status?.avgLatency ?? "—"} ms</span>
          </div>
          <div className="latency-chart">
            {Array.from({ length: 20 }).map((_, index) => {
              const history = status?.history ?? [];
              const offset = Math.max(0, 20 - history.length);
              const item = history[index - offset];
              if (!item) {
                return <div key={`empty-${index}`} className="bar placeholder" />;
              }
              return (
                <div
                  key={`${item.at}-${index}`}
                  className={`bar ${item.ok ? "" : "fail"}`}
                  style={{ height: `${Math.max(5, (item.latencyMs / latencyMax) * 100)}%` }}
                >
                  <span>{item.latencyMs} ms</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="panel" id="ai">
          <div className="panel-title">
            🤖 DeepSeek AI 配置
            <span className={`flag ${configured ? "on" : ""}`} style={{ marginLeft: "auto" }}>
              {configured ? `已配置 · ${keyMasked}` : "未配置"}
            </span>
          </div>
          <div className="settings-grid">
            <div>
              <div className="grid2">
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label className="label">DeepSeek API Key</label>
                  <input
                    className="input"
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    placeholder={keyMasked ? `已保存：${keyMasked}（留空表示不修改）` : "sk-..."}
                    onChange={(event) => setApiKey(event.target.value)}
                  />
                  <div className="hint">密钥只保存在本地 SQLite 的 settings 表中，不写进代码，也不会显示明文。</div>
                </div>
                <div className="field">
                  <label className="label">Base URL</label>
                  <input
                    className="input"
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label">模型</label>
                  <input
                    className="input"
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                  />
                </div>
              </div>
              <div className="pill-row">
                <button className="btn btn-primary" onClick={() => saveSettings(false)} disabled={saveBusy}>
                  {saveBusy ? "保存中…" : "保存配置"}
                </button>
                <button className="btn btn-outline" onClick={testSettings} disabled={testBusy || !configured}>
                  {testBusy ? "测试中…" : "测试连接"}
                </button>
                {configured && (
                  <button className="btn btn-ghost" onClick={() => saveSettings(true)} disabled={saveBusy}>
                    清除密钥
                  </button>
                )}
              </div>
            </div>
            <div className="setting-note">
              <b>它用在哪里？</b>
              <br />
              发布商品选图后，前端提取图片尺寸与主色调，DeepSeek 文本模型据此推断名称、类别、价格、成色和描述并回填表单。
              未配置或调用失败时自动降级为手动填写，不会阻塞发布。
              <div className="status-flags">
                <span className={`flag ${configured ? "on" : ""}`}>{configured ? "AI 已就绪" : "AI 未启用"}</span>
                <span className="flag">超时 30s</span>
                <span className="flag">失败自动降级</span>
                <span className="flag">不发送图片原文件</span>
              </div>
              {!me && <div className="tiny" style={{ marginTop: 8 }}>登录后可保存配置与测试连接。</div>}
            </div>
          </div>
        </div>

        <div className="tabs monitor-tabs">
          {TABS.map((item) => (
            <button
              key={item.key}
              className={`tab ${tab === item.key ? "active" : ""}`}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === "logs" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="monitor-panel">
              <div className="collapse-head" onClick={() => setOpenLogs((value) => !value)}>
                <b>📋 检查日志</b>
                <span className="tiny">
                  最近 20 次 · 点击{openLogs ? "折叠" : "展开"} {openLogs ? "▲" : "▼"}
                </span>
              </div>
              {openLogs && (
                <div className="collapse-body">
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>时间</th>
                          <th>状态</th>
                          <th>延迟</th>
                          <th>商品</th>
                          <th>待批</th>
                          <th>已同意</th>
                          <th>已拒绝</th>
                          <th>留言</th>
                          <th>用户</th>
                          <th>错误</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...(status?.history ?? [])].reverse().map((item, index) => (
                          <tr key={`${item.at}-${index}`}>
                            <td className="strong">{shortTime(item.at)}</td>
                            <td>{item.ok ? "✅ 正常" : "❌ 异常"}</td>
                            <td>{item.latencyMs} ms</td>
                            <td>{item.counts?.products ?? "—"}</td>
                            <td>{item.counts?.pending ?? "—"}</td>
                            <td>{item.counts?.approved ?? "—"}</td>
                            <td>{item.counts?.rejected ?? "—"}</td>
                            <td>{item.counts?.comments ?? "—"}</td>
                            <td>{item.counts?.users ?? "—"}</td>
                            <td>{item.error ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="monitor-panel">
              <div className="collapse-head" onClick={() => setOpenOps((value) => !value)}>
                <b>🧾 用户操作流水</b>
                <span className="tiny">
                  共 {ops?.total ?? 0} 条 · 每 10 秒刷新 · 点击{openOps ? "折叠" : "展开"} {openOps ? "▲" : "▼"}
                </span>
              </div>
              {openOps && (
                <div className="collapse-body">
                  <div className="filter-row" style={{ marginBottom: 12 }}>
                    <select
                      className="select"
                      style={{ width: 150 }}
                      value={opsUser}
                      onChange={(event) => setOpsUser(event.target.value)}
                    >
                      <option value="">全部用户</option>
                      {(ops?.users ?? []).map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <select
                      className="select"
                      style={{ width: 160 }}
                      value={opsAction}
                      onChange={(event) => setOpsAction(event.target.value)}
                    >
                      <option value="">全部操作</option>
                      {(ops?.actions ?? []).map((action) => (
                        <option key={action} value={action}>
                          {action}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setOpsUser("");
                        setOpsAction("");
                      }}
                    >
                      重置筛选
                    </button>
                  </div>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>时间</th>
                          <th>用户</th>
                          <th>操作</th>
                          <th>详情</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(ops?.logs ?? []).map((log) => (
                          <tr key={log.id}>
                            <td className="strong">{formatTime(log.createdAt)}</td>
                            <td>{log.username}</td>
                            <td>
                              <span className="tag">{log.action}</span>
                            </td>
                            <td>{log.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "products" && (
          <div className="monitor-panel">
            {!monStats ? (
              <div className="tiny" style={{ padding: 20 }}>正在统计数据…</div>
            ) : (
              <div className="pie-wrap">
                <div className="chart-card">
                  <h4>商品类别分布</h4>
                  <PieChart data={categoryData} />
                </div>
                <div className="chart-card">
                  <h4>已售 / 在售占比</h4>
                  <PieChart data={statusData} />
                  <div className="tiny" style={{ marginTop: 8, textAlign: "center" }}>
                    已售 {monStats.sold} 件 · 在售 {monStats.onSale} 件 · 累计减碳 {monStats.totalCarbon} kg
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "trends" && (
          <div className="monitor-panel">
            {!monStats ? (
              <div className="tiny" style={{ padding: 20 }}>正在统计趋势…</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <div className="chart-card">
                  <h4>用户注册增长（近 14 天）</h4>
                  <LineChart
                    labels={trendLabels}
                    series={[{ label: "新增注册", color: "#0ea5e9", points: monStats.registrations.map((item) => item.count) }]}
                  />
                </div>
                <div className="chart-card">
                  <h4>每日成交量（近 14 天）</h4>
                  <LineChart
                    labels={trendLabels}
                    series={[{ label: "成交订单", color: "#10b981", points: monStats.sales.map((item) => item.count) }]}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "users" && (
          <div className="monitor-panel">
            {!monStats ? (
              <div className="tiny" style={{ padding: 20 }}>正在统计用户…</div>
            ) : (
              <div className="table-wrap" style={{ maxHeight: "none" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>用户</th>
                      <th>班级</th>
                      <th>注册时间</th>
                      <th>上传商品</th>
                      <th>购买申请</th>
                      <th>卖出</th>
                      <th>留言</th>
                      <th>信誉分</th>
                      <th>等级</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monStats.users.map((user) => (
                      <tr key={user.id}>
                        <td className="strong">{user.username}</td>
                        <td>{user.className}</td>
                        <td>{formatTime(user.createdAt)}</td>
                        <td>{user.products}</td>
                        <td>{user.orders}</td>
                        <td>{user.sold}</td>
                        <td>{user.comments}</td>
                        <td className="strong">{user.score}</td>
                        <td>
                          <span className={`rep-badge ${user.level.tone}`}>
                            {user.level.icon} {user.level.label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="tiny" style={{ marginTop: 18, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <span>
            健康检查：SELECT 1 + 业务表计数，真实计时 · 状态每 5 秒刷新，操作流水每 10 秒刷新
          </span>
          <Link href="/intro" style={{ color: "var(--brand)" }}>
            项目介绍 →
          </Link>
        </div>
      </main>

      <MobileTabBar active="monitor" />
      <PenguinFloat variant="monitor" />
      <EasterEgg />

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={() => {
            loadMe();
            loadStatus();
          }}
        />
      )}
    </>
  );
}

export default function Page() {
  return (
    <ToastProvider>
      <Monitor />
    </ToastProvider>
  );
}
