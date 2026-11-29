export type Card = {
  id: string;
  title: string;
  price: string | null;
  createdTime: number | null;
  image: string | null;
  city: string | null;
  state: string | null;
  sellerId: string | null;
  sellerName: string | null;
  sold: boolean;
  pending: boolean;
  live: boolean;
};

export type Detail = Card & {
  description: string | null;
  photos: string[];
  delivery: string[];
  seller: { id: string | null; name: string | null };
};

export type SearchResult = {
  area: { requested: string | null; slug: string; city: string | null };
  listings: Card[];
  fetchedAt: number;
};

export type Session = {
  cookie: string;
  name: string | null;
  userId: string | null;
  city: string | null;
  addedAt: number;
};

export type LoginStart = {
  id: string;
  status: "ok" | "code" | "blocked" | "error" | "unknown";
  cookie?: string;
  name?: string | null;
  message?: string;
};

const BASE = import.meta.env.BASE_URL || "/";

function withBase(path: string) {
  return `${BASE.replace(/\/$/, "")}${path}`;
}

async function request<T>(path: string, init: RequestInit = {}, cookie?: string) {
  const headers: Record<string, string> = {
    ...(init.body ? { "content-type": "application/json" } : {}),
    ...(cookie ? { "x-fb-cookie": cookie } : {}),
  };
  const res = await fetch(withBase(path), { ...init, headers });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      (data as { error?: string } | null)?.error || `request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export const api = {
  search(cookie: string, q: string, city: string, sort: "new" | "price") {
    const params = new URLSearchParams({ q, city, sort });
    return request<SearchResult>(`/api/search?${params.toString()}`, {}, cookie);
  },
  item(cookie: string, id: string) {
    return request<Detail>(`/api/item/${id}`, {}, cookie);
  },
  session(cookie: string) {
    return request<{
      ok: boolean;
      userId: string | null;
      city: string | null;
      sampleCount: number;
    }>("/api/session", {}, cookie);
  },
  loginStart(email: string, password: string) {
    return request<LoginStart>("/api/auth/start", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  loginCode(id: string, code: string) {
    return request<LoginStart>("/api/auth/code", {
      method: "POST",
      body: JSON.stringify({ id, code }),
    });
  },
  message(cookie: string, sellerId: string, listingId: string, text: string) {
    return request<{ ok: boolean; verified: boolean; sellerId: string }>(
      "/api/message",
      { method: "POST", body: JSON.stringify({ sellerId, listingId, text }) },
      cookie,
    );
  },
  loginImport(cookie: string) {
    return request<{ ok: boolean; userId: string | null; city: string | null; cookie: string }>(
      "/api/auth/import",
      { method: "POST", body: JSON.stringify({ cookie }) },
    );
  },
};

export function imageUrl(url: string | null | undefined) {
  if (!url) return null;
  return withBase(`/api/img?u=${encodeURIComponent(url)}`);
}
