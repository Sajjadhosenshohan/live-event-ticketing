import axios from "axios";

const TOKEN_KEY = "tickets_token";

// The JWT lives in localStorage so REST calls and the WebSocket handshake can both send it
export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string | null) => {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {}
  },
};

// Same origin; next.config.ts forwards /api/v1 to the backend
export const api = axios.create({ baseURL: "/api/v1", timeout: 15000 });
api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const get = async <T,>(url: string, params?: object) => (await api.get<{ result: T }>(url, { params })).data.result;
export const post = async <T,>(url: string, body?: object, headers?: Record<string, string>) =>
  (await api.post<{ result: T }>(url, body, { headers })).data.result;

export type ApiFailure = { status: number; message: string; details?: any };
export function failure(err: unknown): ApiFailure {
  if (axios.isAxiosError(err))
    return { status: err.response?.status ?? 0, message: err.response?.data?.message || "Network error, check your connection", details: err.response?.data?.details };
  return { status: 0, message: "Something went wrong" };
}

export const bdt = (poisha: number) =>
  `৳${(poisha / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" });

// The socket goes straight to the API (Next.js rewrites do not carry WebSockets)
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "http://localhost:5000";
