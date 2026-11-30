import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "./api";

const KEY_SESSION = "ml.session";
const KEY_VIEWED = "ml.viewed";
const KEY_MESSAGED = "ml.messaged";
const KEY_HIDDEN = "ml.hidden";
const KEY_PINNED = "ml.pinned";
const KEY_PREFS = "ml.prefs";
const KEY_HISTORY = "ml.history";

export type Sort = "auto" | "new" | "price_asc" | "price_desc";

export type Prefs = {
  city: string;
  /** "auto" is Marketplace's own relevance order (no sortBy at all). */
  sort: Sort;
  /** Skip listings whose price is Free. */
  hideFree: boolean;
  /** Skip listings that have already been opened. */
  hideViewed: boolean;
  query: string;
  /** Kilometres; 0 means any distance. */
  radius: number;
  /** Only show listings newer than this many days. */
  ageDays: number;
  /** "handoff" opens Messenger; "app" makes the server send it. */
  sendMode: "handoff" | "app";
};

export type Messaged = Record<string, { at: number; sellerId: string | null }>;
export type Saved = {
  at: number;
  title: string;
  price: string | null;
  image: string | null;
  city: string | null;
  createdTime: number | null;
};
export type Viewed = Record<string, Saved>;

export const DEFAULT_PREFS: Prefs = {
  city: "",
  sort: "auto",
  query: "",
  hideFree: false,
  hideViewed: false,
  radius: 0,
  ageDays: 0,
  sendMode: "handoff",
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

/** Older builds stored only a timestamp per viewed listing. */
function migrateViewed(raw: unknown): Viewed {
  const out: Viewed = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "number") {
      out[id] = {
        at: value,
        title: "",
        price: null,
        image: null,
        city: null,
        createdTime: null,
      };
    } else if (value && typeof value === "object") {
      out[id] = value as Saved;
    }
  }
  return out;
}

export function useSession() {
  const [session, setSessionState] = useState<Session | null>(() =>
    read<Session | null>(KEY_SESSION, null),
  );

  const setSession = useCallback((next: Session | null) => {
    setSessionState(next);
    if (next) write(KEY_SESSION, next);
    else localStorage.removeItem(KEY_SESSION);
  }, []);

  return { session, setSession };
}

export function useListingState() {
  const [viewed, setViewed] = useState<Viewed>(() => migrateViewed(read<unknown>(KEY_VIEWED, {})));
  const [messaged, setMessaged] = useState<Messaged>(() => read<Messaged>(KEY_MESSAGED, {}));
  const [hidden, setHidden] = useState<Record<string, Saved>>(() =>
    read<Record<string, Saved>>(KEY_HIDDEN, {}),
  );
  const [pinned, setPinned] = useState<Record<string, Saved>>(() =>
    read<Record<string, Saved>>(KEY_PINNED, {}),
  );

  useEffect(() => write(KEY_VIEWED, viewed), [viewed]);
  useEffect(() => write(KEY_MESSAGED, messaged), [messaged]);
  useEffect(() => write(KEY_HIDDEN, hidden), [hidden]);
  useEffect(() => write(KEY_PINNED, pinned), [pinned]);

  const markViewed = useCallback((entry: Saved & { id: string }) => {
    setViewed((cur) =>
      cur[entry.id]
        ? cur
        : {
            ...cur,
            [entry.id]: {
              at: Date.now(),
              title: entry.title,
              price: entry.price,
              image: entry.image,
              city: entry.city,
              createdTime: entry.createdTime,
            },
          },
    );
  }, []);

  const markMessaged = useCallback((id: string, sellerId: string | null) => {
    setMessaged((cur) => ({ ...cur, [id]: { at: Date.now(), sellerId } }));
  }, []);

  const unmarkMessaged = useCallback((id: string) => {
    setMessaged((cur) => {
      const next = { ...cur };
      delete next[id];
      return next;
    });
  }, []);

  const hide = useCallback((entry: Saved & { id: string }) => {
    setHidden((cur) => ({
      ...cur,
      [entry.id]: {
        at: entry.at,
        title: entry.title,
        price: entry.price,
        image: entry.image,
        city: entry.city,
        createdTime: entry.createdTime,
      },
    }));
  }, []);

  /** Hide many at once — the "hide everything I've seen" button on the Viewed list. */
  const hideMany = useCallback((entries: Array<Saved & { id: string }>) => {
    setHidden((cur) => {
      const next = { ...cur };
      for (const entry of entries) {
        next[entry.id] = {
          at: entry.at,
          title: entry.title,
          price: entry.price,
          image: entry.image,
          city: entry.city,
          createdTime: entry.createdTime,
        };
      }
      return next;
    });
  }, []);

  const unhide = useCallback((id: string) => {
    setHidden((cur) => {
      const next = { ...cur };
      delete next[id];
      return next;
    });
  }, []);

  const pin = useCallback((entry: Saved & { id: string }) => {
    setPinned((cur) => ({
      ...cur,
      [entry.id]: {
        at: entry.at,
        title: entry.title,
        price: entry.price,
        image: entry.image,
        city: entry.city,
        createdTime: entry.createdTime,
      },
    }));
  }, []);

  const unpin = useCallback((id: string) => {
    setPinned((cur) => {
      const next = { ...cur };
      delete next[id];
      return next;
    });
  }, []);

  const togglePin = useCallback((entry: Saved & { id: string }) => {
    setPinned((cur) => {
      if (cur[entry.id]) {
        const next = { ...cur };
        delete next[entry.id];
        return next;
      }
      return {
        ...cur,
        [entry.id]: {
          at: Date.now(),
          title: entry.title,
          price: entry.price,
          image: entry.image,
          city: entry.city,
          createdTime: entry.createdTime,
        },
      };
    });
  }, []);

  const clearViewed = useCallback(() => setViewed({}), []);

  return {
    viewed,
    messaged,
    hidden,
    pinned,
    markViewed,
    markMessaged,
    unmarkMessaged,
    hide,
    hideMany,
    unhide,
    pin,
    unpin,
    togglePin,
    clearViewed,
  };
}

export function usePrefs() {
  const [prefs, setPrefsState] = useState<Prefs>(() => ({
    ...DEFAULT_PREFS,
    ...read<Partial<Prefs>>(KEY_PREFS, {}),
  }));
  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefsState((cur) => {
      const next = { ...DEFAULT_PREFS, ...cur, ...patch };
      write(KEY_PREFS, next);
      return next;
    });
  }, []);
  return { prefs, setPrefs };
}

export function useSearchHistory() {
  const [history, setHistory] = useState<string[]>(() => read<string[]>(KEY_HISTORY, []));

  const remember = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setHistory((cur) => {
      const next = [clean, ...cur.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(
        0,
        10,
      );
      write(KEY_HISTORY, next);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setHistory([]);
    write(KEY_HISTORY, []);
  }, []);

  return { history, remember, clear };
}

/**
 * Makes the phone's back gesture close an overlay instead of leaving the app.
 * Every open sheet pushes one history entry; a popstate closes the top one.
 */
export function useBackClose(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return undefined;
    const token = { mlSheet: true };
    try {
      window.history.pushState(token, "");
    } catch {
      return undefined;
    }
    let handled = false;
    const onPop = () => {
      handled = true;
      close();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // The sheet closed on its own: drop the entry we added.
      if (!handled) {
        try {
          if (window.history.state && (window.history.state as { mlSheet?: boolean }).mlSheet) {
            window.history.back();
          }
        } catch {
          /* ignore */
        }
      }
    };
  }, [open, close]);
}

export function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return useMemo(() => debounced, [debounced]);
}
