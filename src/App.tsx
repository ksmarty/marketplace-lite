import { useCallback, useEffect, useMemo, useState } from "react";
import type { Card } from "./api";
import ChallengeSheet from "./components/ChallengeSheet";
import DetailSheet from "./components/DetailSheet";
import LibrarySheet, { type LibraryKind } from "./components/LibrarySheet";
import Login from "./components/Login";
import SearchView from "./components/SearchView";
import SettingsSheet from "./components/SettingsSheet";
import {
  useBackClose,
  useListingState,
  usePrefs,
  useSession,
  type Saved,
} from "./store";

type Overlay =
  | { kind: "detail"; card: Card }
  | { kind: "settings" }
  | { kind: "library"; lib: LibraryKind }
  | { kind: "challenge" };

export default function App() {
  const { session, setSession } = useSession();
  const { prefs, setPrefs } = usePrefs();
  const listing = useListingState();
  const [stack, setStack] = useState<Overlay[]>([]);
  const [cards, setCards] = useState<Card[]>([]);

  const top = stack.length ? stack[stack.length - 1] : null;
  const push = useCallback((next: Overlay) => setStack((cur) => [...cur, next]), []);
  const pop = useCallback(() => setStack((cur) => cur.slice(0, -1)), []);

  useBackClose(Boolean(top), pop);

  // A sheet sits over the list and is opaque, so the list behind it only has to
  // stop chaining its scroll into the page. It used to be frozen with a
  // `position: fixed` body plus the scroll offset, but iOS then draws fixed
  // overlays against that frozen body, which pushed the action bar up off the
  // bottom of the screen.
  useEffect(() => {
    if (!top) return undefined;
    const { body } = document;
    body.classList.add("sheet-open");
    return () => body.classList.remove("sheet-open");
  }, [top]);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  }, []);

  const openCard = useCallback(
    (card: Card) => {
      listing.markViewed({ at: Date.now(), ...card });
      push({ kind: "detail", card });
    },
    [listing, push],
  );

  const pin = useCallback(
    (card: Card) => {
      listing.togglePin({ at: Date.now(), ...card });
    },
    [listing],
  );

  const counts = useMemo(
    () => ({
      viewed: Object.keys(listing.viewed).length,
      messaged: Object.keys(listing.messaged).length,
      pinned: Object.keys(listing.pinned).length,
      hidden: Object.keys(listing.hidden).length,
    }),
    [listing.viewed, listing.messaged, listing.pinned, listing.hidden],
  );

  const libraryEntries = useCallback(
    (kind: LibraryKind) => {
      const source =
        kind === "viewed"
          ? listing.viewed
          : kind === "messaged"
            ? listing.messaged
            : kind === "pinned"
              ? listing.pinned
              : listing.hidden;
      return Object.entries(source as Record<string, Saved | { at: number; sellerId: string | null }>)
        .map(([id, value]) => {
          const entry: Saved =
            "title" in value
              ? (value as Saved)
              : { at: value.at, title: "", price: null, image: null, city: null, createdTime: null };
          return { id, entry };
        })
        .sort((a, b) => b.entry.at - a.entry.at);
    },
    [listing.viewed, listing.messaged, listing.pinned, listing.hidden],
  );

  const openLibraryCard = useCallback(
    (id: string) => {
      const known = cards.find((c) => c.id === id);
      const saved = libraryEntries("pinned").find((e) => e.id === id)?.entry
        || libraryEntries("hidden").find((e) => e.id === id)?.entry
        || libraryEntries("viewed").find((e) => e.id === id)?.entry;
      const card: Card = known || {
        id,
        title: saved?.title || "Listing",
        price: saved?.price || null,
        createdTime: saved?.createdTime || null,
        image: saved?.image || null,
        city: saved?.city || null,
        state: null,
        sellerId: null,
        sellerName: null,
        sold: false,
        pending: false,
        live: true,
      };
      push({ kind: "detail", card });
    },
    [cards, libraryEntries, push],
  );

  const swipe = useCallback(
    (direction: 1 | -1) => {
      if (!top || top.kind !== "detail") return;
      const index = cards.findIndex((c) => c.id === top.card.id);
      if (index < 0) return;
      const next = cards[index + direction];
      if (!next) return;
      listing.markViewed({ at: Date.now(), ...next });
      setStack((cur) => [...cur.slice(0, -1), { kind: "detail", card: next }]);
    },
    [cards, listing, top],
  );

  if (!session) return <Login onSession={setSession} />;

  const cookie = session.cookie;

  return (
    <div className="app">
      <SearchView
        cookie={cookie}
        prefs={prefs}
        setPrefs={setPrefs}
        viewed={listing.viewed}
        messaged={listing.messaged}
        hidden={listing.hidden}
        pinned={listing.pinned}
        onOpen={openCard}
        onPin={pin}
        onCardsChange={setCards}
        onMarkMessaged={(id, sellerId) => listing.markMessaged(id, sellerId)}
        onOpenSettings={() => push({ kind: "settings" })}
        onOpenChallenge={() => push({ kind: "challenge" })}
        onSignIn={() => {
          setSession(null);
          setStack([]);
        }}
      />

      {top?.kind === "detail" ? (
        <DetailSheet
          key={top.card.id}
          card={top.card}
          cookie={cookie}
          messaged={Boolean(listing.messaged[top.card.id])}
          sendMode={prefs.sendMode}
          pinned={Boolean(listing.pinned[top.card.id])}
          onClose={pop}
          onHide={() => {
            listing.hide({ at: Date.now(), ...top.card });
            pop();
          }}
          onPin={() => pin(top.card)}
          onMessaged={(sellerId) => listing.markMessaged(top.card.id, sellerId)}
          onSwipe={swipe}
        />
      ) : null}

      {top?.kind === "challenge" ? (
        <ChallengeSheet
          cookie={cookie}
          onClose={pop}
          onSolved={(next) => {
            // The challenge usually refreshes the session cookies, so keep what
            // the browser ended up with instead of the header we started from.
            setSession({ ...session, cookie: next });
          }}
        />
      ) : null}

      {top?.kind === "library" ? (
        <LibrarySheet
          kind={top.lib}
          entries={libraryEntries(top.lib)}
          onClose={pop}
          onOpen={openLibraryCard}
          onUnhide={listing.unhide}
          onHideAll={
            top.lib === "viewed"
              ? () => {
                  listing.hideMany(libraryEntries("viewed").map(({ id, entry }) => ({ id, ...entry })));
                  // Close the list so the change is visible: the feed behind it
                  // no longer has those cards.
                  pop();
                }
              : undefined
          }
        />
      ) : null}

      {top?.kind === "settings" ? (
        <SettingsSheet
          session={session}
          counts={counts}
          sendMode={prefs.sendMode}
          onSendModeChange={(mode) => setPrefs({ sendMode: mode })}
          onOpenLibrary={(lib) => setStack((cur) => [...cur.slice(0, -1), { kind: "library", lib }])}
          onOpenChallenge={() => setStack((cur) => [...cur.slice(0, -1), { kind: "challenge" }])}
          onClearViewed={listing.clearViewed}
          onSignOut={() => {
            setSession(null);
            setStack([]);
          }}
          onClose={pop}
        />
      ) : null}
    </div>
  );
}
