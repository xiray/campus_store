"use client";

import { useEffect, useRef, useState } from "react";

type Tone = "primary" | "success" | "danger";

const TONES: Record<Tone, { fill: string; knob: string }> = {
  primary: {
    fill: "linear-gradient(90deg, #12b981, #0891b2)",
    knob: "linear-gradient(135deg, #12b981, #0891b2)",
  },
  success: {
    fill: "linear-gradient(90deg, #10b981, #0d9488)",
    knob: "linear-gradient(135deg, #10b981, #0d9488)",
  },
  danger: {
    fill: "linear-gradient(90deg, #fb7185, #e11d48)",
    knob: "linear-gradient(135deg, #fb7185, #e11d48)",
  },
};

const KNOB = 38;
const GAP = 4;

export default function SlideConfirm({
  label,
  doneLabel = "已完成",
  tone = "primary",
  disabled = false,
  onConfirm,
}: {
  label: string;
  doneLabel?: string;
  tone?: Tone;
  disabled?: boolean;
  onConfirm: () => void | boolean | Promise<void | boolean>;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(0);
  const draggingRef = useRef(false);
  const [progress, setProgress] = useState(0);
  const [width, setWidth] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const setP = (value: number) => {
    const next = Math.max(0, Math.min(1, value));
    progressRef.current = next;
    setProgress(next);
  };

  const travel = Math.max(0, width - KNOB - GAP * 2);

  const moveTo = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left - GAP - KNOB / 2;
    setP(travel > 0 ? x / travel : 0);
  };

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    setP(1);
    try {
      const result = await onConfirm();
      if (result === false) {
        setP(0);
        setBusy(false);
        return;
      }
      setDone(true);
      window.setTimeout(() => {
        setDone(false);
        setP(0);
        setBusy(false);
      }, 1000);
    } catch {
      setP(0);
      setBusy(false);
    }
  };

  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    if (progressRef.current >= 0.88) {
      void finish();
    } else {
      setP(0);
    }
  };

  const handlePointerDown = (event: React.PointerEvent) => {
    if (disabled || busy) return;
    event.preventDefault();
    draggingRef.current = true;
    setDragging(true);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    moveTo(event.clientX);
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    if (!draggingRef.current) return;
    moveTo(event.clientX);
  };

  const handlePointerUp = (event: React.PointerEvent) => {
    if ((event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) {
      (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    }
    endDrag();
  };

  const fillWidth = width > 0 ? GAP + progress * travel + KNOB : `${progress * 100}%`;
  const textColor = progress > 0.5 || done ? "#fff" : "var(--text-2)";
  const toneStyle = TONES[tone];

  return (
    <div
      ref={trackRef}
      className={`slide-confirm tone-${tone} ${disabled ? "disabled" : ""} ${dragging ? "dragging" : ""} ${
        done ? "done" : ""
      }`}
      role="button"
      tabIndex={0}
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (!disabled && !busy) void finish();
        }
      }}
    >
      <div
        className="slide-confirm-fill"
        style={{
          width: typeof fillWidth === "number" ? `${fillWidth}px` : fillWidth,
          background: toneStyle.fill,
        }}
      />
      <div className="slide-confirm-text" style={{ color: textColor }}>
        {done ? doneLabel : label}
      </div>
      <div
        className="slide-confirm-knob"
        style={{
          left: GAP + progress * travel,
          background: done ? toneStyle.knob : "var(--surface)",
          color: done
            ? "#fff"
            : tone === "danger"
              ? "#e11d48"
              : tone === "success"
                ? "#0d9488"
                : "var(--brand)",
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-hidden
      >
        {done ? "✓" : "→"}
      </div>
    </div>
  );
}
