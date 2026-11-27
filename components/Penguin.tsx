"use client";

import { useEffect, useRef, useState } from "react";

const LINES = [
  "旧物不旧，循环有光 ✨",
  "把闲置交给需要它的同学吧～",
  "今天也是低碳的一天 🌱",
  "点击商品卡片，看看有没有心动好物！",
  "交易完成后别忘了互相评价哦～",
];

export function PenguinMini({ onSay }: { onSay?: (text: string) => void }) {
  return (
    <button
      className="penguin-mini"
      title="点我说句话"
      onClick={() => onSay?.(LINES[Math.floor(Math.random() * LINES.length)])}
      aria-label="企鹅助手"
    >
      🐧
    </button>
  );
}

export function PenguinFloat({
  variant = "default",
}: {
  variant?: "default" | "monitor" | "intro";
}) {
  const [bubble, setBubble] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const say = () => {
    const extra =
      variant === "monitor"
        ? ["我戴着眼镜，正在盯着数据库健康度 👓", "每 5 秒检查一次，服务很稳！"]
        : variant === "intro"
          ? ["翻页可以用方向键、滚轮或左右滑动～", "这十页讲完了整个项目的玩法 🎓"]
          : LINES;
    setBubble(extra[Math.floor(Math.random() * extra.length)]);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setBubble(null), 3600);
  };

  return (
    <>
      {bubble && <div className="penguin-bubble">{bubble}</div>}
      <button className="penguin-float" onClick={say} aria-label="企鹅助手">
        {variant === "monitor" ? (
          <span style={{ position: "relative", display: "inline-block" }}>
            🐧
            <span style={{ position: "absolute", left: "50%", top: "38%", transform: "translateX(-50%)", fontSize: 18 }}>
              👓
            </span>
          </span>
        ) : (
          <span className={variant === "intro" ? "intro-penguin" : undefined}>🐧</span>
        )}
      </button>
    </>
  );
}
