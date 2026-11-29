import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "./api";

const KEY_SESSION = "ml.session";
const KEY_VIEWED = "ml.viewed";
const KEY_MESSAGED = "ml.messaged";
const KEY_HIDDEN = "ml.hidden";
const KEY_PREFS = "ml.prefs";

export type Prefs = {
  city: string;
  sort: "new" | "price";
  query: string;
  /** "handoff" opens Messenger; "app" makes the server send it. */
  sendMode: "handoff" | "app";
};
export type Messaged = Record<string, { at: number; sellerId: string | null }>;
export type HiddenEntry = {
  at: number;
  title: string;
  price: string | null;
  image: string | null;
};
export type Viewed = Record<string, number>;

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
  const [viewed, setViewed] = useState<Viewed>(() => read<Viewed>(KEY_VIEWED, {}));
  const [messaged, setMessaged] = useState<Messaged>(() => read<Messaged>(KEY_MESSAGED, {}));
  const [hidden, setHidden] = useState<Record<string, HiddenEntry>>(() =>
    read<Record<string, HiddenEntry>>(KEY_HIDDEN, {}),
  );

  useEffect(() => write(KEY_VIEWED, viewed), [viewed]);
  useEffect(() => write(KEY_MESSAGED, messaged), [messaged]);
  useEffect(() => write(KEY_HIDDEN, hidden), [hidden]);

  const markViewed = useCallback((id: string) => {
    setViewed((cur) => (cur[id] ? cur : { ...cur, [id]: Date.now() }));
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

  const hide = useCallback((entry: HiddenEntry & { id: string }) => {
    setHidden((cur) => ({
      ...cur,
      [entry.id]: { at: entry.at, title: entry.title, price: entry.price, image: entry.image },
    }));
  }, []);

  const unhide = useCallback((id: string) => {
    setHidden((cur) => {
      const next = { ...cur };
      delete next[id];
      return next;
    });
  }, []);

  const clearViewed = useCallback(() => setViewed({}), []);

  return {
    viewed,
    messaged,
    hidden,
    markViewed,
    markMessaged,
    unmarkMessaged,
    hide,
    unhide,
    clearViewed,
  };
}

export function usePrefs() {
  const [prefs, setPrefsState] = useState<Prefs>(() =>
    read<Prefs>(KEY_PREFS, { city: "", sort: "new", query: "", sendMode: "handoff" }),
  );
  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefsState((cur) => {
      const next = { ...cur, sendMode: cur.sendMode || "handoff", ...patch };
      write(KEY_PREFS, next);
      return next;
    });
  }, []);
  return { prefs, setPrefs };
}

export function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return useMemo(() => debounced, [debounced]);
}
