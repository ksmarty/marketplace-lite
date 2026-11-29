import { useEffect, useRef, useState } from "react";
import { api } from "../api";

const POPULAR = [
  "Toronto",
  "Mississauga",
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
  "Seattle",
  "Miami",
  "Boston",
];

export default function CitySheet({
  current,
  onClose,
  onPick,
}: {
  current: string;
  onClose: () => void;
  onPick: (city: string) => void;
}) {
  const [draft, setDraft] = useState(current);
  const [suggestions, setSuggestions] = useState<string[]>(POPULAR.slice(0, 8));
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      input.current?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let live = true;
    const term = draft.trim();
    if (!term) {
      setSuggestions(POPULAR.slice(0, 8));
      return undefined;
    }
    api
      .cities(term)
      .then(({ cities }) => {
        if (live) {
          const merged = [...new Set([...cities, ...POPULAR.filter((c) => c.toLowerCase().startsWith(term.toLowerCase()))])];
          setSuggestions(merged.slice(0, 8));
        }
      })
      .catch(() => {
        if (live) setSuggestions([]);
      });
    return () => {
      live = false;
    };
  }, [draft]);

  const apply = (city: string) => {
    const clean = city.trim();
    if (!clean) return;
    onPick(clean);
    onClose();
  };

  return (
    <div className="settings">
      <div className="settings-head">
        <h2>Area</h2>
        <button className="close" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="settings-scroll">
        <form
          className="city-form"
          onSubmit={(e) => {
            e.preventDefault();
            apply(draft);
          }}
        >
          <input
            ref={input}
            className="search-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="City or town"
            autoComplete="off"
            enterKeyHint="search"
          />
          <button className="primary small" type="submit">
            Go
          </button>
        </form>
        <div className="city-suggestions">
          {suggestions.map((city) => (
            <button
              key={city}
              className={`chip${city.toLowerCase() === current.toLowerCase() ? " on" : ""}`}
              onClick={() => apply(city)}
            >
              {city}
            </button>
          ))}
        </div>
        <p className="fineprint">
          Facebook resolves the slug itself. If a town is unknown it falls back to your account's
          home city — the chip always shows the city that was actually searched.
        </p>
      </div>
    </div>
  );
}
