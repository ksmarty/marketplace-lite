import { useEffect, useRef, useState } from "react";
import { api, type Card, type SearchResult } from "../api";
import { useDebounced, type Prefs } from "../store";
import ListingCard from "./ListingCard";

const CITY_SUGGESTIONS = [
  "Toronto",
  "Vancouver",
  "Hamilton",
  "Ottawa",
  "Montreal",
  "Calgary",
  "Edmonton",
  "Winnipeg",
  "New York",
  "Los Angeles",
  "San Francisco",
  "Chicago",
  "Boston",
  "Seattle",
  "Miami",
  "Austin",
];

type Props = {
  cookie: string;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  viewed: Record<string, number>;
  messaged: Record<string, { at: number; sellerId: string | null }>;
  hidden: Record<string, unknown>;
  onOpen: (card: Card) => void;
  onOpenSettings: () => void;
};

export default function SearchView({
  cookie,
  prefs,
  setPrefs,
  viewed,
  messaged,
  hidden,
  onOpen,
  onOpenSettings,
}: Props) {
  const query = prefs.query;
  const debouncedQuery = useDebounced(query, 400);
  const [data, setData] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editCity, setEditCity] = useState(false);
  const [cityDraft, setCityDraft] = useState(prefs.city);
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    api
      .search(cookie, debouncedQuery, prefs.city, prefs.sort)
      .then((res) => {
        if (requestId.current !== id) return;
        setData(res);
      })
      .catch((err: Error) => {
        if (requestId.current !== id) return;
        setError(err.message);
      })
      .finally(() => {
        if (requestId.current === id) setLoading(false);
      });
  }, [cookie, debouncedQuery, prefs.city, prefs.sort]);

  const areaLabel = data?.area.city || prefs.city || "Area";
  const listings = (data?.listings ?? []).filter((l) => !(l.id in hidden));
  const hiddenCount = (data?.listings ?? []).length - listings.length;

  function applyCity(value: string) {
    setPrefs({ city: value });
    setCityDraft(value);
    setEditCity(false);
  }

  return (
    <div className="search-view">
      <header className="topbar">
        <div className="search-row">
          <input
            className="search-input"
            value={query}
            onChange={(e) => setPrefs({ query: e.target.value })}
            placeholder="Search Marketplace"
            type="search"
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="search"
          />
          <button className="icon" onClick={onOpenSettings} aria-label="You">
            ☰
          </button>
        </div>
        <div className="filters">
          <button className="chip location" onClick={() => setEditCity((v) => !v)}>
            {areaLabel}
            <span className="caret">▾</span>
          </button>
          <div className="segmented">
            <button
              className={prefs.sort === "new" ? "on" : ""}
              onClick={() => setPrefs({ sort: "new" })}
            >
              New
            </button>
            <button
              className={prefs.sort === "price" ? "on" : ""}
              onClick={() => setPrefs({ sort: "price" })}
            >
              Cheap
            </button>
          </div>
          {loading ? <span className="spinner" /> : null}
        </div>

        {editCity ? (
          <div className="city-editor">
            <div className="city-input-row">
              <input
                value={cityDraft}
                onChange={(e) => setCityDraft(e.target.value)}
                placeholder="City or region id"
                autoCapitalize="words"
                autoCorrect="off"
                onKeyDown={(e) => {
                  if (e.key === "Enter") applyCity(cityDraft.trim());
                }}
                autoFocus
              />
              <button className="primary small" onClick={() => applyCity(cityDraft.trim())}>
                Go
              </button>
            </div>
            <div className="city-suggestions">
              {CITY_SUGGESTIONS.filter((c) =>
                cityDraft ? c.toLowerCase().includes(cityDraft.toLowerCase()) : true,
              )
                .slice(0, 8)
                .map((c) => (
                  <button key={c} className="chip" onClick={() => applyCity(c)}>
                    {c}
                  </button>
                ))}
            </div>
          </div>
        ) : null}
      </header>

      <main className="results">
        {error ? (
          <div className="notice">
            <p>{error}</p>
            <button
              className="ghost small"
              onClick={() => setPrefs({ city: prefs.city })}
            >
              Retry
            </button>
          </div>
        ) : null}

        {loading && !listings.length ? (
          <div className="grid">
            {Array.from({ length: 6 }).map((_, i) => (
              <div className="card skeleton" key={i}>
                <div className="thumb" />
                <div className="meta">
                  <div className="bar short" />
                  <div className="bar" />
                </div>
              </div>
            ))}
          </div>
        ) : listings.length ? (
          <>
            <div className="result-meta">
              <span>
                {listings.length} {listings.length === 1 ? "listing" : "listings"}
              </span>
              {hiddenCount > 0 ? <span className="muted">{hiddenCount} hidden</span> : null}
            </div>
            <div className="grid">
              {listings.map((card, i) => (
                <ListingCard
                  key={card.id}
                  index={i}
                  card={card}
                  viewed={!!viewed[card.id]}
                  messaged={!!messaged[card.id]}
                  onOpen={() => onOpen(card)}
                />
              ))}
            </div>
          </>
        ) : (
          !loading && (
            <div className="notice">
              <p>Nothing here.</p>
              <p className="muted small">
                Try a broader search, or switch the area to a bigger city.
              </p>
            </div>
          )
        )}
      </main>
    </div>
  );
}
