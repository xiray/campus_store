export function flyToMy(source?: HTMLElement | null, emoji = "🛍️") {
  if (typeof window === "undefined") return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mobileTarget =
    document.querySelector<HTMLElement>('.tabbar [data-fly-target="my"]') ?? null;
  const desktopTarget = document.querySelector<HTMLElement>('[data-fly-target="my"]');
  const target =
    mobileTarget && mobileTarget.offsetParent !== null ? mobileTarget : desktopTarget;
  if (!target) return;

  const pulse = () => {
    target.classList.remove("fly-target-pulse");
    void target.offsetWidth;
    target.classList.add("fly-target-pulse");
    window.setTimeout(() => target.classList.remove("fly-target-pulse"), 800);
  };

  if (reduce) {
    pulse();
    return;
  }

  const tRect = target.getBoundingClientRect();
  const sRect = source?.getBoundingClientRect();
  const startX = sRect && sRect.width ? sRect.left + sRect.width / 2 : window.innerWidth / 2;
  const startY = sRect && sRect.height ? sRect.top + sRect.height / 2 : window.innerHeight * 0.55;
  const endX = tRect.left + tRect.width / 2;
  const endY = tRect.top + tRect.height / 2;
  const midX = (startX + endX) / 2 + 40;
  const midY = Math.min(startY, endY) - 120;

  const chip = document.createElement("div");
  chip.className = "fly-chip";
  chip.textContent = emoji;
  document.body.appendChild(chip);

  const animation = chip.animate(
    [
      {
        transform: `translate(-50%, -50%) translate(${startX}px, ${startY}px) scale(1) rotate(0deg)`,
        opacity: 1,
      },
      {
        transform: `translate(-50%, -50%) translate(${midX}px, ${midY}px) scale(0.9) rotate(14deg)`,
        opacity: 1,
        offset: 0.55,
      },
      {
        transform: `translate(-50%, -50%) translate(${endX}px, ${endY}px) scale(0.16) rotate(-8deg)`,
        opacity: 0.35,
      },
    ],
    { duration: 900, easing: "cubic-bezier(.3,.7,.35,1)", fill: "forwards" },
  );

  animation.onfinish = () => {
    chip.remove();
    pulse();
  };
  animation.oncancel = () => chip.remove();
}
