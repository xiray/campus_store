import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // dev 使用 .next-dev（见 scripts/dev.mjs），避免覆盖生产构建
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["node:sqlite"],
  poweredByHeader: false,
  devIndicators: false,
  images: { unoptimized: true },
};

export default nextConfig;
