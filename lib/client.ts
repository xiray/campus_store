export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  if (init.body && !(init.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  let data: unknown = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  const payload = data as { ok?: boolean; error?: string; code?: string };
  if (!res.ok || payload.ok === false) {
    throw new ApiError(payload.error || `请求失败（${res.status}）`, res.status, payload.code);
  }
  return data as T;
}

export function postJSON<T = Record<string, unknown>>(url: string, body: unknown): Promise<T> {
  return api<T>(url, { method: "POST", body: JSON.stringify(body) });
}

export function putJSON<T = Record<string, unknown>>(url: string, body: unknown): Promise<T> {
  return api<T>(url, { method: "PUT", body: JSON.stringify(body) });
}

export function patchJSON<T = Record<string, unknown>>(url: string, body: unknown): Promise<T> {
  return api<T>(url, { method: "PATCH", body: JSON.stringify(body) });
}

export function del<T = Record<string, unknown>>(url: string): Promise<T> {
  return api<T>(url, { method: "DELETE" });
}
