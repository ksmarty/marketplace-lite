import type { Sort } from "./store";

export type Card = {
  id: string;
  title: string;
  price: string | null;
  createdTime: number | null;
  image: string | null;
  city: string | null;
  state: string | null;
  /** Neighbourhood when Facebook renders one, otherwise the city. */
  area?: string | null;
  /** The full location string Facebook shows, e.g. "Toronto, ON". */
  place?: string | null;
  sellerId: string | null;
  sellerName: string | null;
  sold: boolean;
  pending: boolean;
  live: boolean;
  /** Distance from the searched city, in km. City-granular, so usually 0. */
  km?: number | null;
};

export type Rating = { average: number; count: number };

export type Detail = Card & {
  description: string | null;
  photos: string[];
  delivery: string[];
  seller: { id: string | null; name: string | null };
  rating?: Rating | null;
  /** `source` says whether this is the seller's own pin or the middle of their city. */
  coords?: { lat: number; lon: number; source?: "listing" | "city" } | null;
  place?: string | null;
  /** True when a thread about this listing already exists, whoever started it. */
  messaged?: boolean | null;
};

export type Area = {
  requested: string | null;
  slug: string;
  city: string | null;
  matched: boolean;
  coords: { lat: number; lon: number } | null;
  radius: number | null;
};

export type SearchResult = {
  area: Area;
  listings: Card[];
  page: number;
  next: boolean;
  source: { slug: string; query: string; sort: string | null } | null;
  fetchedAt: number;
};

export type Thread = {
  ok: boolean;
  reason: "no-dock" | "empty-thread" | null;
  title: string | null;
  messages: { mine: boolean; time: string; from: string; text: string }[];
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
    const body = data as { error?: string; code?: string; retryAfterMs?: number | null } | null;
    const error = new Error(body?.error || `request failed (${res.status})`) as Error & {
      code?: string | null;
      status?: number;
      retryAfterMs?: number | null;
    };
    error.code = body?.code ?? null;
    error.status = res.status;
    error.retryAfterMs = body?.retryAfterMs ?? null;
    throw error;
  }
  return data as T;
}

export type SearchArgs = {
  q: string;
  city: string;
  sort: Sort;
  radius?: number;
  age?: number;
  page?: number;
  /** false hides free listings. */
  free?: boolean;
};

export const api = {
  search(cookie: string, args: SearchArgs) {
    const params = new URLSearchParams({
      q: args.q,
      city: args.city,
      sort: args.sort,
    });
    if (args.radius) params.set("radius", String(args.radius));
    if (args.age) params.set("age", String(args.age));
    if (args.page) params.set("page", String(args.page));
    if (args.free === false) params.set("free", "0");
    return request<SearchResult>(`/api/search?${params.toString()}`, {}, cookie);
  },
  item(cookie: string, id: string) {
    return request<Detail>(`/api/item/${id}`, {}, cookie);
  },
  cities(q: string) {
    return request<{ cities: string[] }>(
      `/api/cities?q=${encodeURIComponent(q)}`,
    );
  },
  thread(cookie: string, listingId: string, sellerId: string) {
    const params = new URLSearchParams({ listingId, sellerId });
    return request<Thread>(`/api/thread?${params.toString()}`, {}, cookie);
  },
  /** Whether this listing already has a thread with its seller. */
  threadCheck(cookie: string, listingId: string, sellerId: string) {
    const params = new URLSearchParams({ listingId, sellerId });
    return request<{ messaged: boolean | null; cached?: boolean }>(
      `/api/messaged?${params.toString()}`,
      {},
      cookie,
    );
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
  /** Cheap, local: tells the UI whether the app's browser is already running. */
  browserHealth() {
    return request<{ ok: boolean; warm: boolean; starting: boolean; idleMs: number }>(
      "/api/browser",
    );
  },
  loginImport(cookie: string) {
    return request<{ ok: boolean; userId: string | null; city: string | null; cookie: string }>(
      "/api/auth/import",
      { method: "POST", body: JSON.stringify({ cookie }) },
    );
  },
  /**
   * The security check, handled by hand: the container keeps the page open and
   * these calls hand us a picture of it and put our taps back into it.
   */
  challenge: {
    open(cookie: string) {
      return request<{ ok: boolean; page: ChallengePage }>("/api/challenge/open", {
        method: "POST",
        body: JSON.stringify({ cookie }),
      });
    },
    input(id: string, payload: ChallengeInput) {
      return request<{ ok: boolean; page: ChallengePage }>(
        `/api/challenge/${id}/input`,
        { method: "POST", body: JSON.stringify(payload) },
      );
    },
    auto(id: string) {
      return request<{ ok: boolean; page: ChallengePage }>(`/api/challenge/${id}/auto`, {
        method: "POST",
      });
    },
    check(id: string) {
      return request<{
        ok: boolean;
        cleared: boolean;
        listings: number;
        cookie: string;
        page: ChallengePage;
      }>(
        `/api/challenge/${id}/check`,
        { method: "POST" },
      );
    },
    close(id: string) {
      return request<{ ok: boolean; closed: boolean }>(`/api/challenge/${id}`, {
        method: "DELETE",
      });
    },
  },
  /** Stop the pause without waiting it out. */
  retry() {
    return request<{ ok: boolean }>("/api/retry", { method: "POST" });
  },
};

export type ChallengePage = {
  id: string;
  url: string;
  width: number;
  height: number;
  checkpoint: boolean;
  title: string;
  text: string;
  buttons: string[];
  pressed?: string[];
};

export type ChallengeInput = {
  kind: "click" | "type" | "key" | "scroll";
  x?: number;
  y?: number;
  text?: string;
};

/** True when Facebook is asking for a security check and asked the app to wait. */
export function blockedUntil(err: unknown) {
  const value = (err as { retryAfterMs?: number | null } | null)?.retryAfterMs;
  return typeof value === "number" && value > 0 ? Date.now() + value : null;
}

/** True when Facebook has signed the saved cookie out (not a transient failure). */
export function isSessionError(err: unknown) {
  return Boolean(
    err && typeof err === "object" && (err as { code?: string | null }).code === "session",
  );
}

export function imageUrl(url: string | null | undefined) {
  if (!url) return null;
  return withBase(`/api/img?u=${encodeURIComponent(url)}`);
}

/** Picture of the page the container is holding, cache-busted per redraw. */
/**
 * `fresh` asks the server to let the page settle before it takes the picture:
 * the check renders its form after the first paint, so a plain snapshot can
 * catch skeletons where the buttons should be.
 */
export function challengeShot(id: string, tick: number, fresh = false) {
  return withBase(`/api/challenge/${id}/shot.png?t=${tick}${fresh ? "&fresh=1" : ""}`);
}
