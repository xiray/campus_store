import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fail, ok, requireUser } from "@/lib/api";

export const runtime = "nodejs";

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  const auth = await requireUser();
  if (auth.response) return auth.response;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("图片上传失败，请重试");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return fail("请选择要上传的图片");

  const ext = MIME_EXT[file.type];
  if (!ext) return fail("仅支持 jpg / png / webp 格式的图片");
  if (file.size > 5 * 1024 * 1024) return fail("图片大小不能超过 5MB");
  if (file.size === 0) return fail("图片内容为空");

  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
  const dir = path.join(process.cwd(), "uploads", day);
  await fs.mkdir(dir, { recursive: true });
  const name = `${crypto.randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(path.join(dir, name), buffer);

  return ok({ url: `/api/uploads/${day}/${name}`, size: file.size, name: file.name.slice(0, 80) });
}
