"use client";

import { useEffect, useRef, useState } from "react";

type PieDatum = { label: string; value: number; color: string };

function useThemeVersion(): string {
  const [theme, setTheme] = useState("light");
  useEffect(() => {
    const read = () => setTheme(document.documentElement.dataset.theme || "light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export function PieChart({ data, size = 220 }: { data: PieDatum[]; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<{ label: string; value: number; pct: number; x: number; y: number } | null>(
    null,
  );
  const [active, setActive] = useState<number | null>(null);
  const theme = useThemeVersion();

  const total = data.reduce((sum, item) => sum + item.value, 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const outer = size / 2 - 6;
    const inner = outer * 0.58;

    if (total === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, outer, 0, Math.PI * 2);
      ctx.arc(cx, cy, inner, 0, Math.PI * 2, true);
      ctx.fillStyle = "rgba(148,163,184,0.18)";
      ctx.fill();
      return;
    }

    let start = -Math.PI / 2;
    data.forEach((item, index) => {
      const angle = (item.value / total) * Math.PI * 2;
      const grow = active === index ? 4 : 0;
      ctx.beginPath();
      ctx.arc(cx, cy, outer + grow, start, start + angle);
      ctx.arc(cx, cy, inner, start + angle, start, true);
      ctx.closePath();
      ctx.fillStyle = item.color;
      ctx.fill();
      if (active === index) {
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      start += angle;
    });

    ctx.fillStyle = theme === "dark" ? "#edf2f7" : "#0f172a";
    ctx.textAlign = "center";
    ctx.font = "700 22px system-ui, sans-serif";
    ctx.fillText(String(total), cx, cy - 2);
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillStyle = theme === "dark" ? "#94a3b8" : "#64748b";
    ctx.fillText("合计", cx, cy + 16);
  }, [data, size, active, total, theme]);

  return (
    <div className="pie-canvas-wrap" ref={wrapRef}>
      <div style={{ position: "relative", width: size, height: size }}>
        <canvas
          ref={canvasRef}
          style={{ width: size, height: size, cursor: "pointer" }}
          onMouseMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            const cx = size / 2;
            const cy = size / 2;
            const dx = x - cx;
            const dy = y - cy;
            const r = Math.sqrt(dx * dx + dy * dy);
            const outer = size / 2 - 6;
            const inner = outer * 0.58;
            if (r < inner || r > outer + 6 || total === 0) {
              setHover(null);
              setActive(null);
              return;
            }
            let angle = Math.atan2(dy, dx) + Math.PI / 2;
            if (angle < 0) angle += Math.PI * 2;
            let acc = 0;
            let hit: number | null = null;
            data.forEach((item, index) => {
              const portion = (item.value / total) * Math.PI * 2;
              if (angle >= acc && angle < acc + portion) hit = index;
              acc += portion;
            });
            if (hit === null) return;
            setActive(hit);
            const item = data[hit];
            setHover({
              label: item.label,
              value: item.value,
              pct: Math.round((item.value / total) * 1000) / 10,
              x,
              y,
            });
          }}
          onMouseLeave={() => {
            setHover(null);
            setActive(null);
          }}
        />
        {hover && (
          <div
            style={{
              position: "absolute",
              left: Math.min(Math.max(hover.x + 12, 0), size - 110),
              top: Math.max(hover.y - 10, 0),
              background: "var(--surface)",
              border: "1px solid var(--line)",
              boxShadow: "var(--shadow)",
              borderRadius: 10,
              padding: "6px 10px",
              fontSize: 12,
              pointerEvents: "none",
              whiteSpace: "nowrap",
              zIndex: 2,
            }}
          >
            <b>{hover.label}</b> · {hover.value} 件（{hover.pct}%）
          </div>
        )}
      </div>
      <div className="legend">
        {data.map((item) => (
          <div className="legend-item" key={item.label}>
            <span className="legend-dot" style={{ background: item.color }} />
            {item.label}
            <b>{item.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

type Series = { label: string; color: string; points: number[] };

export function LineChart({
  labels,
  series,
  height = 220,
}: {
  labels: string[];
  series: Series[];
  height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  const theme = useThemeVersion();

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(Math.max(320, el.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padLeft = 34;
    const padRight = 12;
    const padTop = 16;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const max = Math.max(1, ...series.flatMap((item) => item.points));
    const yMax = Math.max(1, Math.ceil(max * 1.2));
    const step = labels.length > 1 ? plotW / (labels.length - 1) : plotW;

    const lineColor =
      theme === "dark" ? "rgba(148,163,184,0.18)" : "rgba(148,163,184,0.28)";
    const textColor = "#94a3b8";

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.font = "10px system-ui, sans-serif";
    ctx.fillStyle = textColor;
    ctx.textAlign = "right";
    for (let i = 0; i <= 2; i++) {
      const y = padTop + (plotH / 2) * i;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      const value = (yMax / 2) * (2 - i);
      ctx.fillText(Number.isInteger(value) ? String(value) : value.toFixed(1), padLeft - 6, y + 3);
    }

    ctx.textAlign = "center";
    labels.forEach((label, index) => {
      if (index % 2 !== 0 && index !== labels.length - 1) return;
      const x = padLeft + step * index;
      ctx.fillText(label.slice(5), x, height - 8);
    });

    for (const item of series) {
      ctx.beginPath();
      item.points.forEach((value, index) => {
        const x = padLeft + step * index;
        const y = padTop + plotH - (value / yMax) * plotH;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = "round";
      ctx.stroke();

      ctx.lineTo(padLeft + step * (item.points.length - 1), padTop + plotH);
      ctx.lineTo(padLeft, padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = `${item.color}1f`;
      ctx.fill();

      item.points.forEach((value, index) => {
        const x = padLeft + step * index;
        const y = padTop + plotH - (value / yMax) * plotH;
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = item.color;
        ctx.fill();
      });
    }
  }, [labels, series, width, height, theme]);

  return (
    <div ref={wrapRef} className="line-canvas-wrap">
      <div className="pill-row" style={{ marginBottom: 6 }}>
        {series.map((item) => (
          <span key={item.label} className="legend-item" style={{ fontSize: 11.5 }}>
            <span className="legend-dot" style={{ background: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
      <canvas ref={canvasRef} style={{ width: "100%", maxWidth: width, height }} />
    </div>
  );
}
