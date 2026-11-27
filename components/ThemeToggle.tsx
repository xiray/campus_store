"use client";

import { useEffect, useState } from "react";

export default function ThemeToggle({ className = "icon-btn" }: { className?: string }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("campus-theme", next);
    } catch {
      // ignore
    }
  };

  return (
    <button className={className} onClick={toggle} title="切换暗色模式" aria-label="切换暗色模式">
      {theme === "dark" ? "🌙" : "☀️"}
    </button>
  );
}
