import fs from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(_request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await ctx.params;
  if (!segments || segments.length === 0) return new Response("Not found", { status: 404 });
  if (segments.some((seg) => seg.includes("..") || seg.includes("\\") || seg.includes("/"))) {
    return new Response("Bad request", { status: 400 });
  }
  const root = path.join(process.cwd(), "uploads");
  const target = path.join(root, ...segments);
  const resolved = path.resolve(target);
  if (!resolved.startsWith(path.resolve(root) + path.sep)) {
    return new Response("Forbidden", { status: 403 });
  }
  try {
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved).slice(1).toLowerCase();
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
