"use client";

import { useEffect } from "react";

/**
 * 全局微交互：
 * - 液体水波（从点击坐标扩散）
 * - 磁吸光晕（主按钮跟随指针轻微位移）
 * 按下回弹由 CSS 的 scale 属性负责（见 globals.css）。
 */
export default function GlobalFX() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    const rippleTimers = new WeakMap<HTMLElement, number>();

    const onPointerDown = (event: PointerEvent) => {
      if (reduce || event.button !== 0) return;
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        ".btn, .chip, .tab, .icon-btn, .fav-btn, .side-link, .plus",
      );
      if (!target) return;
      if (
        (target instanceof HTMLButtonElement && target.disabled) ||
        target.getAttribute("aria-disabled") === "true" ||
        target.classList.contains("disabled")
      ) {
        return;
      }
      const rect = target.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (getComputedStyle(target).position === "static") {
        target.style.position = "relative";
      }
      target.style.overflow = "hidden";

      const size = Math.max(rect.width, rect.height) * 2.4;
      target.style.setProperty("--rx", `${event.clientX - rect.left - size / 2}px`);
      target.style.setProperty("--ry", `${event.clientY - rect.top - size / 2}px`);
      target.style.setProperty("--rsize", `${size}px`);
      target.style.setProperty(
        "--ripple",
        target.classList.contains("btn-primary")
          ? "rgba(255, 255, 255, 0.45)"
          : "color-mix(in srgb, var(--brand) 42%, transparent)",
      );

      target.classList.remove("liquid-fx");
      void target.offsetWidth;
      target.classList.add("liquid-fx");

      const previous = rippleTimers.get(target);
      if (previous) window.clearTimeout(previous);
      rippleTimers.set(
        target,
        window.setTimeout(() => target.classList.remove("liquid-fx"), 700),
      );
    };

    const bindMagnetic = (el: HTMLElement) => {
      if (el.dataset.magnetic === "1") return;
      el.dataset.magnetic = "1";
      el.classList.add("magnetic-js");
      const strength = el.classList.contains("plus") ? 4 : 7;
      const onMove = (event: PointerEvent) => {
        const rect = el.getBoundingClientRect();
        const dx = (event.clientX - (rect.left + rect.width / 2)) / rect.width;
        const dy = (event.clientY - (rect.top + rect.height / 2)) / rect.height;
        el.style.setProperty("--mgx", `${(dx * strength * 2).toFixed(1)}px`);
        el.style.setProperty("--mgy", `${(dy * strength * 2).toFixed(1)}px`);
      };
      const reset = () => {
        el.style.setProperty("--mgx", "0px");
        el.style.setProperty("--mgy", "0px");
      };
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerleave", reset);
      el.addEventListener("blur", reset);
    };

    const scan = () => {
      if (!finePointer) return;
      document
        .querySelectorAll<HTMLElement>(".btn-primary, .tabbar-publish .plus")
        .forEach(bindMagnetic);
    };

    let scheduled = false;
    const scheduleScan = () => {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(() => {
        scheduled = false;
        scan();
      });
    };

    scan();
    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("pointerdown", onPointerDown, true);

    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, []);

  return null;
}
