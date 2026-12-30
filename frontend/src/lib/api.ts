const TOKEN_KEY = "javbus_token";
const USER_KEY = "javbus_user";

let onUnauthorizedCallback: (() => void) | null = null;

export function setOnUnauthorized(cb: (() => void) | null) {
  onUnauthorizedCallback = cb;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser<T = { id: number; username: string; email: string }>(): T | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function setStoredAuth(token: string, user: unknown) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

export function proxyCoverUrl(url: string, referer = ""): string {
  if (!url) return "";
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  const params = new URLSearchParams({ url, referer });
  const token = getToken();
  if (token) params.set("access_token", token);
  return `/api/cover/proxy?${params.toString()}`;
}

export function nosubImageUrl(path: string): string {
  const params = new URLSearchParams({ path });
  const token = getToken();
  if (token) params.set("access_token", token);
  return `/api/missing-subs/image?${params.toString()}`;
}

export function extractErrorMessage(data: unknown, fallback = "请求失败"): string {
  if (!data || typeof data !== "object") return fallback;
  const obj = data as Record<string, unknown>;
  const detail = obj.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) =>
        typeof item === "string"
          ? item
          : item && typeof item === "object"
            ? String((item as Record<string, unknown>).msg || (item as Record<string, unknown>).message || "")
            : ""
      )
      .filter(Boolean);
    if (parts.length) return parts.join("；");
  }
  if (typeof obj.message === "string" && obj.message.trim()) return obj.message;
  return fallback;
}

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const existingHeaders = (options.headers as Record<string, string>) || {};
  const headers = authHeaders(
    options.body !== undefined && !("Content-Type" in existingHeaders)
      ? { "Content-Type": "application/json", ...existingHeaders }
      : existingHeaders
  );
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && getToken()) {
    clearStoredAuth();
    onUnauthorizedCallback?.();
  }
  return res;
}

export async function apiJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await apiFetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(extractErrorMessage(data, `HTTP ${res.status}`), res.status, data);
  }
  return data as T;
}
