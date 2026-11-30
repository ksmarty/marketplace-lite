import { ArrowUpDown, Car, Clock, DollarSign, EyeOff, MapPin, Menu, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, blockedUntil, isSessionError, type Area, type Card } from "../api";
import {
  useBackClose,
  useDebounced,
  useSearchHistory,
  type Prefs,
  type Sort,
  type Viewed,
} from "../store";
import CitySheet from "./CitySheet";
import ListingCard from "./ListingCard";
import OptionSheet from "./OptionSheet";
import { knownThread, rememberThread } from "../threadCache";
import { useBrowserNote } from "../useBrowserNote";

const RADII = [0, 5, 10, 25, 50, 100];
const AGES = [0, 1, 2, 3, 7, 14, 30, 90];

function radiusLabel(radius: number) {
  return radius ? `${radius} km` : "Any distance";
}

function ageLabel(days: number) {
  if (!days) return "Any time";
  if (days === 1) return "1 day";
  if (days === 7) return "1 week";
  if (days === 14) return "2 weeks";
  if (days === 30) return "1 month";
  if (days === 90) return "3 months";
  return `${days} days`;
}

function sortLabel(sort: Sort) {
  if (sort === "new") return "Newest";
  if (sort === "price_asc") return "Lowest price";
  if (sort === "price_desc") return "Highest price";
  return "Auto";
}

const SORTS: { value: Sort; label: string; hint?: string }[] = [
  { value: "auto", label: "Auto", hint: "Marketplace's own order" },
  { value: "new", label: "Newest", hint: "Newly posted first" },
  { value: "price_asc", label: "Lowest price", hint: "Cheapest first" },
  { value: "price_desc", label: "Highest price", hint: "Most expensive first" },
];

export default function SearchView({
  cookie,
  prefs,
  setPrefs,
  viewed,
  messaged,
  hidden,
  pinned,
  onOpen,
  onPin,
  onCardsChange,
  onMarkMessaged,
  onOpenSettings,
  onSignIn,
  onOpenChallenge,
}: {
  cookie: string;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  viewed: Viewed;
  messaged: Record<string, { at: number; sellerId: string | null }>;
  hidden: Record<string, unknown>;
  pinned: Record<string, unknown>;
  onOpen: (card: Card) => void;
  onPin: (card: Card) => void;
  onCardsChange: (cards: Card[]) => void;
  onMarkMessaged: (id: string, sellerId: string | null) => void;
  onOpenSettings: () => void;
  onSignIn: () => void;
  onOpenChallenge: () => void;
}) {
  const [text, setText] = useState(prefs.query);
  const debounced = useDebounced(text, 350);
  const [items, setItems] = useState<Card[]>([]);
  const [area, setArea] = useState<Area | null>(null);
  const [page, setPage] = useState(0);
  const [next, setNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const searchNote = useBrowserNote(loading);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cityOpen, setCityOpen] = useState(false);
  const [picker, setPicker] = useState<"distance" | "time" | "sort" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sessionDead, setSessionDead] = useState(false);
  const [nonce, setNonce] = useState(0);
  // When Facebook asks for a security check it also says how long to wait, so
  // the app counts that down instead of inviting a retry that would only make
  // the check harder to clear.
  const [pausedUntil, setPausedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const { history, remember } = useSearchHistory();
  const token = useRef(0);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPrefs({ query: debounced });
  }, [debounced, setPrefs]);

  useEffect(() => {
    const id = ++token.current;
    setLoading(true);
    setError(null);
    setArea(null);
    api
      .search(cookie, {
        q: debounced,
        city: prefs.city,
        sort: prefs.sort,
        radius: prefs.radius,
        age: prefs.ageDays,
        page: 0,
        free: !prefs.hideFree,
      })
      .then((result) => {
        if (id !== token.current) return;
        setItems(result.listings);
        setArea(result.area);
        setPage(0);
        setNext(result.next);
        setSessionDead(false);
        setPausedUntil(null);
        setHistoryOpen(false);
      })
      .catch((err: unknown) => {
        if (id !== token.current) return;
        setItems([]);
        setNext(false);
        // An expired cookie used to show "Nothing here", which reads as "no
        // listings" instead of "sign in again".
        setSessionDead(isSessionError(err));
        setPausedUntil(isSessionError(err) ? null : blockedUntil(err));
        setError(isSessionError(err) ? null : err instanceof Error ? err.message : "Search failed.");
      })
      .finally(() => {
        if (id === token.current) setLoading(false);
      });
  }, [cookie, debounced, prefs.city, prefs.sort, prefs.radius, prefs.ageDays, prefs.hideFree, nonce]);

  // A conversation started outside the app leaves no flag in anything we can
  // read — only the listing's own message control knows. So each card is asked
  // about once, one at a time, and marked when a thread exists.
  const swept = useRef(new Set<string>());

  useEffect(() => {
    if (!items.length) return undefined;
    // The whole page is asked about, so a thread started long ago still gets its
    // indicator without anyone opening the listing. Answers are cached locally,
    // and each card is claimed only when its own turn comes, so a remount
    // resumes the sweep instead of skipping the rest of the page.
    const queue = items.filter((card) => !messaged[card.id]).slice(0, 24);
    if (!queue.length) return undefined;
    let alive = true;
    (async () => {
      for (const card of queue) {
        if (!alive) return;
        if (swept.current.has(card.id)) continue;
        swept.current.add(card.id);
        const cached = knownThread(card.id);
        if (cached === true) {
          onMarkMessaged(card.id, card.sellerId || null);
          continue;
        }
        if (cached === false) continue;
        try {
          const result = await api.threadCheck(cookie, card.id, card.sellerId || "");
          if (!alive) return;
          if (typeof result?.messaged !== "boolean") continue;
          rememberThread(card.id, result.messaged);
          if (result.messaged) onMarkMessaged(card.id, card.sellerId || null);
        } catch {
          /* a background check is a nicety, never an error on screen */
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [items, cookie, messaged, onMarkMessaged]);

  useEffect(() => {
    if (!pausedUntil) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [pausedUntil]);

  const waitSeconds = pausedUntil ? Math.max(0, Math.ceil((pausedUntil - now) / 1000)) : 0;

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !next) return;
    const id = token.current;
    setLoadingMore(true);
    try {
      let cursor = page;
      let more: boolean = next;
      let added = 0;
      // Some pages contribute nothing new (same listings, other sort order), so
      // walk a couple of sources before giving up on this scroll.
      for (let hop = 0; hop < 3 && more; hop += 1) {
        const result = await api.search(cookie, {
          q: debounced,
          city: prefs.city,
          sort: prefs.sort,
          radius: prefs.radius,
          age: prefs.ageDays,
          page: cursor + 1,
          free: !prefs.hideFree,
        });
        if (id !== token.current) return;
        cursor = result.page;
        more = result.next;
        setItems((cur) => {
          const seen = new Set(cur.map((c) => c.id));
          const fresh = result.listings.filter((c) => c.id && !seen.has(c.id));
          added += fresh.length;
          return fresh.length ? [...cur, ...fresh] : cur;
        });
        setPage(cursor);
        setNext(more);
        if (added > 0) break;
      }
    } catch {
      /* keep what is on screen */
    } finally {
      if (id === token.current) setLoadingMore(false);
    }
  }, [
    cookie,
    debounced,
    loading,
    loadingMore,
    next,
    page,
    prefs.city,
    prefs.radius,
    prefs.ageDays,
    prefs.sort,
  ]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore]);

  useEffect(() => {
    onCardsChange(items);
  }, [items, onCardsChange]);

  // The history list floats over the filter row, so a tap anywhere else has to
  // dismiss it — otherwise the first tap on a chip lands on a history row.
  useEffect(() => {
    if (!historyOpen) return undefined;
    const onDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".history-list") || target === input.current) return;
      setHistoryOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [historyOpen]);

  useBackClose(cityOpen || picker !== null, () => {
    setCityOpen(false);
    setPicker(null);
  });

  // A listing you have messaged a seller about was necessarily opened, so it
  // counts as seen even when it was never stored as viewed.
  const seen = new Set([...Object.keys(viewed), ...Object.keys(messaged)]);
  const visible = items.filter(
    (item) => !(item.id in hidden) && !(prefs.hideViewed && seen.has(item.id)),
  );
  // The chip names the city that was picked, not the one that came back: while
  // a request is in flight there is no answer yet, and "Area" says nothing.
  const city = prefs.city || area?.city || "Area";

  return (
    <div className="search-view">
      <header className="topbar">
        <div className="search-row">
          <div className="search-field">
          <input
            className="search-input"
            type="search"
            ref={input}
            value={text}
            placeholder="Search Marketplace"
            enterKeyHint="search"
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setHistoryOpen(true)}
            onBlur={() => window.setTimeout(() => setHistoryOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                remember(text);
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
          {text ? (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setText("");
                input.current?.focus();
              }}
            >
              <X size={15} strokeWidth={2.4} aria-hidden="true" />
            </button>
          ) : null}
          </div>
          <button className="icon" aria-label="You" onClick={onOpenSettings}>
            <Menu size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        <div className="filters">
          <button className="chip location" onClick={() => setCityOpen(true)}>
            <MapPin className="chip-icon" size={17} strokeWidth={1.8} aria-hidden />
            <span className="chip-text">{city}</span>
            <span className="caret" />
          </button>
          <div className="filters-scroll">
            <button
              className={`chip${prefs.radius ? " on" : " icon"}`}
              aria-label={`Distance: ${radiusLabel(prefs.radius)}`}
              title={radiusLabel(prefs.radius)}
              onClick={() => setPicker("distance")}
            >
              <Car className="chip-icon" size={17} strokeWidth={1.8} aria-hidden />
              {prefs.radius ? <span className="chip-num">{prefs.radius}</span> : null}
            </button>
            <button
              className={`chip icon${prefs.ageDays ? " on" : ""}`}
              aria-label={`Posted: ${ageLabel(prefs.ageDays)}`}
              title={ageLabel(prefs.ageDays)}
              onClick={() => setPicker("time")}
            >
              <Clock className="chip-icon" size={17} strokeWidth={1.8} aria-hidden />
            </button>
            {debounced ? (
              <button
                className={`chip icon${prefs.sort === "auto" ? "" : " on"}`}
                aria-label={`Sort: ${sortLabel(prefs.sort)}`}
                title={sortLabel(prefs.sort)}
                onClick={() => setPicker("sort")}
              >
                <ArrowUpDown className="chip-icon" size={17} strokeWidth={1.8} aria-hidden />
              </button>
            ) : null}
            <button
              className={`chip icon${prefs.hideFree ? " on" : ""}`}
              aria-label={prefs.hideFree ? "Free listings hidden" : "Hide free listings"}
              title={prefs.hideFree ? "Free hidden" : "No free"}
              onClick={() => setPrefs({ hideFree: !prefs.hideFree })}
            >
              <span className="chip-icon strike">
                <DollarSign size={17} strokeWidth={1.8} aria-hidden />
              </span>
            </button>
            <button
              className={`chip icon${prefs.hideViewed ? " on" : ""}`}
              aria-label={prefs.hideViewed ? "Viewed listings hidden" : "Hide viewed listings"}
              title={prefs.hideViewed ? "Viewed hidden" : "No seen"}
              onClick={() => setPrefs({ hideViewed: !prefs.hideViewed })}
            >
              <EyeOff className="chip-icon" size={17} strokeWidth={1.8} aria-hidden />
            </button>
            {loading ? <span className="spinner" /> : null}
          </div>
        </div>

        {historyOpen && history.length ? (
          <div className="history-list solo">
            {history.map((term) => (
              <button
                key={term}
                className="opt-row"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setText(term);
                  remember(term);
                  setHistoryOpen(false);
                }}
              >
                <span className="opt-label">{term}</span>
                <span className="opt-hint">recent</span>
              </button>
            ))}
          </div>
        ) : null}
      </header>

      <main className={`results${historyOpen ? " is-behind" : ""}`}>
        {sessionDead ? (
          <div className="notice">
            <p>Facebook signed this session out. Sign in again to keep browsing.</p>
            <button className="primary small" onClick={onSignIn}>
              Sign in
            </button>
          </div>
        ) : null}

        {error && !sessionDead ? (
          <div className="notice">
            <p>{error}</p>
            {pausedUntil ? (
              <>
                <button className="primary small" onClick={onOpenChallenge}>
                  Handle the check
                </button>
                <button
                  className="ghost small"
                  onClick={() => {
                    setPausedUntil(null);
                    api.retry()
                      .catch(() => {})
                      .finally(() => setNonce((n) => n + 1));
                  }}
                >
                  {waitSeconds > 0
                    ? `Skip the wait (${Math.ceil(waitSeconds / 60)} min)`
                    : "Retry"}
                </button>
              </>
            ) : (
              <button
                className="ghost small"
                disabled={waitSeconds > 0}
                onClick={() => setNonce((n) => n + 1)}
              >
                {waitSeconds > 0
                  ? `Retry in ${Math.floor(waitSeconds / 60)}:${String(waitSeconds % 60).padStart(2, "0")}`
                  : "Retry"}
              </button>
            )}
          </div>
        ) : null}

        {!error && !sessionDead ? (
          <div className="result-meta">
            <span>
              {visible.length}
              {loadingMore ? "+" : ""} listings
            </span>
          </div>
        ) : null}

        {loading && searchNote ? (
          <div className="search-note">
            <span className="spinner" />
            {searchNote}
          </div>
        ) : null}

        <div className="grid">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="card skeleton" style={{ animationDelay: `${i * 60}ms` }}>
                  <div className="thumb" />
                  <div className="meta">
                    <div className="bar w40" />
                    <div className="bar" />
                    <div className="bar w60" />
                  </div>
                </div>
              ))
            : visible.map((card, index) => (
                <ListingCard
                  key={card.id}
                  card={card}
                  index={index}
                  viewed={seen.has(card.id)}
                  messaged={Boolean(messaged[card.id])}
                  pinned={Boolean(pinned[card.id])}
                  onOpen={() => onOpen(card)}
                  onPin={() => onPin(card)}
                />
              ))}
        </div>

        {!loading && !error && !sessionDead && visible.length === 0 ? (
          <div className="notice">Nothing here. Try a broader search or a bigger area.</div>
        ) : null}

        <div ref={sentinel} className="sentinel" />
        {loadingMore ? <div className="loading-more">Loading more…</div> : null}
      </main>

      {picker === "distance" ? (
        <OptionSheet
          title="Distance"
          options={RADII.map((km) => ({ value: km, label: radiusLabel(km) }))}
          value={prefs.radius}
          onClose={() => setPicker(null)}
          onPick={(radius) => setPrefs({ radius })}
        />
      ) : null}

      {picker === "time" ? (
        <OptionSheet
          title="Posted"
          options={AGES.map((days) => ({ value: days, label: ageLabel(days) }))}
          value={prefs.ageDays}
          onClose={() => setPicker(null)}
          onPick={(ageDays) => setPrefs({ ageDays })}
        />
      ) : null}

      {picker === "sort" ? (
        <OptionSheet
          title="Sort"
          options={SORTS}
          value={prefs.sort}
          onClose={() => setPicker(null)}
          onPick={(sort) => setPrefs({ sort })}
        />
      ) : null}

      {cityOpen ? (
        <CitySheet
          current={prefs.city || area?.city || "Toronto"}
          onClose={() => setCityOpen(false)}
          onPick={(nextCity) => setPrefs({ city: nextCity })}
        />
      ) : null}
    </div>
  );
}
