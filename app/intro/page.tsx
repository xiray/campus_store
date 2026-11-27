"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import ThemeToggle from "@/components/ThemeToggle";
import { PenguinFloat } from "@/components/Penguin";
import { ToastProvider } from "@/components/Toast";

type Slide = {
  eyebrow: string;
  title: string;
  lead: string;
  bullets: Array<{ icon: string; text: string }>;
  figure: React.ReactNode;
  penguin: string;
};

function Intro() {
  const [index, setIndex] = useState(0);
  const total = 10;
  const wheelLock = useRef(0);
  const touchX = useRef<number | null>(null);

  const go = useCallback(
    (next: number) => {
      setIndex((prev) => {
        const value = Math.max(0, Math.min(total - 1, typeof next === "number" ? next : prev));
        return value === prev ? prev : value;
      });
    },
    [total],
  );

  const next = useCallback(() => setIndex((prev) => Math.min(total - 1, prev + 1)), [total]);
  const prev = useCallback(() => setIndex((value) => Math.max(0, value - 1)), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(event.key)) {
        event.preventDefault();
        next();
      } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) {
        event.preventDefault();
        prev();
      } else if (event.key === "Home") {
        go(0);
      } else if (event.key === "End") {
        go(total - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, next, prev, total]);

  const slides: Slide[] = [
    {
      eyebrow: "Campus Reuse · 项目介绍",
      title: "让闲置在校园里继续发光",
      lead: "一个面向校内闲置交易的全栈作品：发布、申请、审批、沟通、评价、碳减排与实时监控，全部跑在一台机器上。",
      bullets: [
        { icon: "🌱", text: "旧物流转 + 低碳校园 + 社交沟通，串成完整可演示的产品" },
        { icon: "⚙️", text: "Next.js 15 + React 19 + TypeScript + SQLite，开箱即用" },
        { icon: "🖥️", text: "三个入口：闲置市场 / 实时监控面板 / 项目介绍" },
      ],
      figure: (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span className="big-emoji">🐧</span>
            <div>
              <div style={{ fontSize: 13, color: "var(--text-3)", letterSpacing: 1 }}>CAMPUS REUSE</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>校园旧物回收市场</div>
            </div>
          </div>
          <div className="figure-row">
            <span className="figure-pill">/ 闲置市场</span>
            <span className="figure-pill">/monitor 监控</span>
            <span className="figure-pill">/intro 介绍</span>
          </div>
          <div className="figure-row">
            <span className="figure-pill"><b>3</b> 个入口页面</span>
            <span className="figure-pill"><b>8</b> 张监控状态卡</span>
            <span className="figure-pill"><b>10</b> 页使用说明</span>
          </div>
        </>
      ),
      penguin: "欢迎来到校园旧物回收市场，跟着我翻十页就全懂啦～",
    },
    {
      eyebrow: "01 · 开始使用",
      title: "注册、登录与身份",
      lead: "昵称即身份，密码至少 3 位。勾选「保持登录」后，关闭浏览器再打开依然在线。",
      bullets: [
        { icon: "📝", text: "注册填写用户名、班级、密码和确认密码，用户名不可重复" },
        { icon: "🔐", text: "不勾选保持登录时，关闭标签页后登录状态即失效" },
        { icon: "🧪", text: "内置测试账号：张同学 / 李同学 / 王同学，密码均为 123456" },
      ],
      figure: (
        <>
          <div className="figure-card">
            <b>张同学</b>
            计科2301班 · 金牌 96
          </div>
          <div className="figure-card">
            <b>李同学</b>
            软工2302班 · 优秀 88
          </div>
          <div className="figure-card">
            <b>王同学</b>
            数媒2301班 · 良好 71
          </div>
          <div className="figure-pill">登录后右上角显示「用户名（班级）」</div>
        </>
      ),
      penguin: "点击右上角「登录 / 注册」，试试用张同学登录吧！",
    },
    {
      eyebrow: "02 · 发布商品",
      title: "一次发布，AI 帮你写好信息",
      lead: "选图后 AI 自动回填名称、类别、价格、成色与描述；觉得不合适可以随时手动修改。",
      bullets: [
        { icon: "🖼️", text: "支持 jpg / png / webp，单张最大 5MB，图片按日期存进 uploads/" },
        { icon: "🧺", text: "批量发布最多 12 件：图片、名称、类别、价格各自独立" },
        { icon: "✏️", text: "只有发布者本人能在详情页编辑、删除自己的商品" },
      ],
      figure: (
        <>
          <div className="figure-card">
            <b>《高等数学》第七版</b>
            书本教材 · 25 元 · 85 新 · 库存 1
          </div>
          <div className="figure-row">
            <span className="figure-pill">95新</span>
            <span className="figure-pill">8成新</span>
            <span className="figure-pill">6成新</span>
          </div>
          <div className="figure-card">
            <b>AI 智能识别</b>
            读取图片尺寸与主色调，回填商品信息；未配置密钥则自动降级手动填写
          </div>
        </>
      ),
      penguin: "在监控面板里填好 DeepSeek Key，AI 识别就生效啦。",
    },
    {
      eyebrow: "03 · 挑选商品",
      title: "筛选、排序、收藏",
      lead: "分类、关键词、价格区间、状态筛选，四种排序随意组合；列表每 5 秒自动刷新。",
      bullets: [
        { icon: "🏷️", text: "全部 + 7 个类别：书本、文具、数码、生活、服装、运动、其他" },
        { icon: "📈", text: "默认按卖家信誉优先，信誉相同则新发布的排前面" },
        { icon: "♡", text: "收藏状态保存在 localStorage，卡片和详情页都能收藏" },
      ],
      figure: (
        <>
          <div className="figure-row">
            <span className="figure-pill">🔍 高数</span>
            <span className="figure-pill">信誉优先 ↓</span>
            <span className="figure-pill">价格 10–50</span>
          </div>
          <div className="figure-card">
            <b>📚 《高等数学》第七版</b>
            ¥25 · 剩 1 件 · 张同学 👑 金牌
          </div>
          <div className="figure-card">
            <b>💻 罗技 M330 鼠标</b>
            ¥45 · 剩 2 件 · 张同学 👑 金牌
          </div>
          <div className="figure-card">
            <b>🏀 斯伯丁 7 号篮球</b>
            已售出 · 35 元
          </div>
        </>
      ),
      penguin: "搜索框里输入「高数」，马上就能看到张同学的书～",
    },
    {
      eyebrow: "04 · 购买申请",
      title: "从申请到成交，库存与密码都安排好",
      lead: "买家提交申请，卖家核对后同意或拒绝。同意的瞬间扣库存、生成取货密码，并给双方留下系统消息。",
      bullets: [
        { icon: "🧮", text: "数量不能超过库存；同一买家待批申请累计也不能超过库存" },
        { icon: "✅", text: "卖家同意后扣减库存，库存归零自动标记为已售" },
        { icon: "🔁", text: "被拒绝后可以调整数量重新申请" },
      ],
      figure: (
        <>
          <div className="figure-card">
            <b>待卖家确认</b>
            王同学申请「26 寸山地自行车」× 1
          </div>
          <div className="figure-card">
            <b>已同意 · 取货密码 5831</b>
            库存 2 → 1，系统消息已追加到对话
          </div>
          <div className="figure-row">
            <span className="figure-pill">🎉 撒花</span>
            <span className="figure-pill">📣 成交横幅</span>
            <span className="figure-pill">🔔 红点提醒</span>
          </div>
        </>
      ),
      penguin: "卖家同意后会出现 4 位取货密码，记得当面交接哦。",
    },
    {
      eyebrow: "05 · 留言沟通",
      title: "公开留言 + 申请内私聊",
      lead: "商品下的留言所有人可见，成交协商则留在每笔申请的对话里，只有买卖双方能说话。",
      bullets: [
        { icon: "💬", text: "留言区每 5 秒自动刷新，输入草稿时会自动暂停刷新" },
        { icon: "🔒", text: "私聊包含买家申请、卖家审批与系统成交消息" },
        { icon: "🔔", text: "对方的新消息会在「我的管理」对应 Tab 上亮红点" },
      ],
      figure: (
        <>
          <div className="figure-card">
            <b>李同学</b>
            请问书上的笔记是铅笔还是荧光笔？
          </div>
          <div className="figure-card">
            <b>张同学（卖家）</b>
            是荧光笔，重点章节比较集中～
          </div>
          <div className="figure-card">
            <b>系统消息</b>
            卖家已同意申请，取货密码 5831。
          </div>
        </>
      ),
      penguin: "留言公开、私聊安静，两种沟通方式各有各的用处。",
    },
    {
      eyebrow: "06 · 信誉分",
      title: "信誉分规则已经调整",
      lead: "新版规则把分数交给真实成交和评价：发布分封顶，差评权重高于好评，刷商品再也涨不了分。",
      bullets: [
        { icon: "🌱", text: "基础 60 分，发布每件 +2（最多 +10），卖出 +8、买入 +4" },
        { icon: "😊", text: "收到笑脸 +3，收到哭脸 −5，每人只能评价同一人一次" },
        { icon: "👑", text: "等级：金牌 ≥95、优秀 80–94、良好 65–79、普通 <65" },
      ],
      figure: (
        <>
          <div className="figure-row">
            <span className="rep-badge gold">👑 金牌 ≥95</span>
            <span className="rep-badge excellent">🌟 优秀 80–94</span>
          </div>
          <div className="figure-row">
            <span className="rep-badge good">🌱 良好 65–79</span>
            <span className="rep-badge normal">⚪ 普通 &lt;65</span>
          </div>
          <div className="figure-card">
            <b>60 + 封顶发布分 + 成交分 + 评价分</b>
            分数实时计算，限制在 0–200，不单独存表
          </div>
        </>
      ),
      penguin: "刷发布数量没有用，认真交易才是涨分正道～",
    },
    {
      eyebrow: "07 · 我的管理",
      title: "五个 Tab 管理一切交易",
      lead: "申请、购买、在售商品、卖出订单、收藏，所有状态在一处看清楚，红点提醒不会漏掉变化。",
      bullets: [
        { icon: "📮", text: "我的申请：待确认、已拒绝、尚未查看的已同意申请" },
        { icon: "🛍️", text: "我的购买：已查看过的成交订单，凭密码取货并评价" },
        { icon: "📦", text: "我的商品 / 我的卖出 / 我的收藏：管理在售、成交与心愿单" },
      ],
      figure: (
        <>
          <div className="figure-row">
            <span className="figure-pill">我的申请 ①</span>
            <span className="figure-pill">我的购买</span>
          </div>
          <div className="figure-row">
            <span className="figure-pill">我的商品</span>
            <span className="figure-pill">我的卖出 ②</span>
            <span className="figure-pill">我的收藏</span>
          </div>
          <div className="figure-card">
            <b>红点</b>
            申请被处理、卖家新回复、收到新申请、买家新回复都会亮起
          </div>
        </>
      ),
      penguin: "点右上角头像就能打开「我的管理」五个 Tab。",
    },
    {
      eyebrow: "08 · 监控面板",
      title: "服务健康，真的在查数据库",
      lead: "每次检查都会真实执行一次 SQLite 查询并计时，状态每 5 秒刷新，操作流水每 10 秒刷新。",
      bullets: [
        { icon: "🩺", text: "8 张状态卡：服务、检查次数、在线率、延迟、商品、申请、留言、用户" },
        { icon: "📊", text: "延迟柱状图 + 类别饼图 + 注册增长与成交趋势折线图" },
        { icon: "🤖", text: "DeepSeek API 就在监控面板里配置，密钥只存本地" },
      ],
      figure: (
        <>
          <div className="figure-row">
            <span className="figure-pill">🟢 服务正常</span>
            <span className="figure-pill">在线率 100%</span>
            <span className="figure-pill">延迟 1.2 ms</span>
          </div>
          <div className="figure-row">
            <span className="figure-pill">📦 商品 10</span>
            <span className="figure-pill">📮 申请 4</span>
            <span className="figure-pill">👥 用户 4</span>
          </div>
          <div className="figure-card">
            <b>检查历史</b>
            保存在进程内存中，重启后归零；业务数据不受影响
          </div>
        </>
      ),
      penguin: "我戴上眼镜盯着数据库，面板里的数字都是真的！",
    },
    {
      eyebrow: "09 · 常见问题",
      title: "准备好开始交易了吗？",
      lead: "还有疑问？这几个高频问题也许能帮到你。",
      bullets: [
        { icon: "🖼️", text: "图片存放在 uploads/ 目录，通过 /api/uploads/... 访问，最大 5MB" },
        { icon: "🗑️", text: "删除商品不会删除历史申请，申请里会显示「商品已删除」" },
        { icon: "🎉", text: "隐藏彩蛋：依次按 ↑↑↓↓←→←→ b a b a x y z，输入密码 sasu2026" },
      ],
      figure: (
        <>
          <div className="figure-card">
            <b>清除所有数据</b>
            主界面页脚入口，管理员密码默认 123，会清空账号与业务数据
          </div>
          <div className="figure-card">
            <b>DeepSeek 配置</b>
            监控面板 → AI 配置，保存后发布商品即可自动识别
          </div>
          <div className="figure-row">
            <Link className="btn btn-primary btn-sm" href="/">
              开始交易
            </Link>
            <Link className="btn btn-outline btn-sm" href="/monitor">
              打开监控
            </Link>
          </div>
        </>
      ),
      penguin: "十页讲完啦，去市场淘一件闲置吧，旧物不旧，循环有光！",
    },
  ];

  const slide = slides[index];

  return (
    <div className="intro-page">
      <header className="intro-top">
        <Link href="/" className="brand">
          <span className="brand-logo">♻️</span>
          <span className="brand-text">
            <strong>校园旧物回收市场</strong>
            <span>项目介绍 · 10 页</span>
          </span>
        </Link>
        <div className="pill-row">
          <Link href="/" className="btn btn-outline btn-sm">
            进入市场
          </Link>
          <Link href="/monitor" className="btn btn-ghost btn-sm">
            监控面板
          </Link>
          <ThemeToggle />
          <span className="tiny" style={{ marginLeft: 6 }}>
            方向键 / 滚轮 / 左右滑动翻页
          </span>
        </div>
      </header>

      <div
        className="deck"
        onWheel={(event) => {
          const now = Date.now();
          if (now - wheelLock.current < 600) return;
          if (Math.abs(event.deltaY) < 12) return;
          wheelLock.current = now;
          if (event.deltaY > 0) next();
          else prev();
        }}
        onTouchStart={(event) => {
          touchX.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          if (touchX.current === null) return;
          const end = event.changedTouches[0]?.clientX ?? touchX.current;
          const diff = touchX.current - end;
          if (Math.abs(diff) >= 50) {
            if (diff > 0) next();
            else prev();
          }
          touchX.current = null;
        }}
      >
        {slides.map((item, slideIndex) => (
          <section
            key={item.title}
            className={`slide ${slideIndex === index ? "active" : ""} ${slideIndex < index ? "prev" : ""}`}
            aria-hidden={slideIndex !== index}
          >
            <div className={`slide-inner ${slideIndex === 0 ? "" : ""}`}>
              <div>
                <div className="slide-eyebrow">{item.eyebrow}</div>
                <h2>
                  {item.title}
                  {slideIndex === 6 && (
                    <span className="ai-badge" style={{ marginLeft: 10, verticalAlign: "middle" }}>
                      已调整
                    </span>
                  )}
                </h2>
                <p className="lead">{item.lead}</p>
                <ul className="slide-bullets">
                  {item.bullets.map((bullet) => (
                    <li key={bullet.text}>
                      <span className="dot-ico">{bullet.icon}</span>
                      <span>{bullet.text}</span>
                    </li>
                  ))}
                </ul>
                {slideIndex === 0 && (
                  <div className="hero-actions" style={{ marginTop: 24 }}>
                    <Link className="btn btn-primary" href="/">
                      进入闲置市场
                    </Link>
                    <Link className="btn btn-outline" href="/monitor">
                      查看监控面板
                    </Link>
                  </div>
                )}
              </div>
              <div className="slide-figure">{item.figure}</div>
            </div>
          </section>
        ))}

        <div className="slide-nav">
          <button className="icon-btn" onClick={prev} disabled={index === 0} aria-label="上一页">
            ←
          </button>
          <div className="dots">
            {slides.map((item, slideIndex) => (
              <button
                key={item.title}
                className={`dot ${slideIndex === index ? "active" : ""}`}
                onClick={() => go(slideIndex)}
                aria-label={`第 ${slideIndex + 1} 页`}
              />
            ))}
          </div>
          <button
            className="icon-btn"
            onClick={next}
            disabled={index === slides.length - 1}
            aria-label="下一页"
          >
            →
          </button>
        </div>
        <div className="slide-counter">
          {index + 1} / {slides.length}
        </div>
      </div>

      <div
        className="penguin-bubble"
        style={{
          position: "fixed",
          left: 24,
          bottom: 26,
          right: "auto",
          maxWidth: 300,
          display: "flex",
          gap: 8,
          alignItems: "flex-start",
        }}
      >
        <span style={{ fontSize: 20 }}>🐧</span>
        <span>{slide.penguin}</span>
      </div>

      <PenguinFloat variant="intro" />
    </div>
  );
}

export default function Page() {
  return (
    <ToastProvider>
      <Intro />
    </ToastProvider>
  );
}
