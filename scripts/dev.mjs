import { spawn } from "node:child_process";
import path from "node:path";

// 开发模式使用独立的构建目录，避免覆盖生产构建（.next）。
// 这样 `npm run dev` 和 `npm start` 可以同时运行，互不影响。
const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, NEXT_DIST_DIR: ".next-dev" },
});

child.on("exit", (code) => process.exit(code ?? 0));
