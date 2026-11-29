import { useEffect, useState } from "react";
import type { Card, Session } from "./api";
import Login from "./components/Login";
import SearchView from "./components/SearchView";
import DetailSheet from "./components/DetailSheet";
import SettingsSheet from "./components/SettingsSheet";
import { useListingState, usePrefs, useSession } from "./store";

export default function App() {
  const { session, setSession } = useSession();
  const { prefs, setPrefs } = usePrefs();
  const listingState = useListingState();
  const [active, setActive] = useState<Card | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  }, []);

  function handleSession(next: Session) {
    setSession(next);
    if (next.city && !prefs.city) setPrefs({ city: next.city });
  }

  if (!session) return <Login onSession={handleSession} />;

  return (
    <>
      <SearchView
        cookie={session.cookie}
        prefs={prefs}
        setPrefs={setPrefs}
        viewed={listingState.viewed}
        messaged={listingState.messaged}
        hidden={listingState.hidden}
        onOpen={(card) => {
          listingState.markViewed(card.id);
          setActive(card);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {active ? (
        <DetailSheet
          card={active}
          cookie={session.cookie}
          messaged={!!listingState.messaged[active.id]}
          sendMode={prefs.sendMode}
          onClose={() => setActive(null)}
          onHide={() => {
            listingState.hide({
              id: active.id,
              at: Date.now(),
              title: active.title,
              price: active.price,
              image: active.image,
            });
            setActive(null);
          }}
          onMessaged={() => listingState.markMessaged(active.id, active.sellerId)}
          onUnmessaged={() => listingState.unmarkMessaged(active.id)}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsSheet
          session={session}
          hidden={listingState.hidden}
          viewedCount={Object.keys(listingState.viewed).length}
          messagedCount={Object.keys(listingState.messaged).length}
          onUnhide={listingState.unhide}
          onClearViewed={listingState.clearViewed}
          onSignOut={() => {
            setSettingsOpen(false);
            setActive(null);
            setSession(null);
          }}
          onClose={() => setSettingsOpen(false)}
          sendMode={prefs.sendMode}
          onSendModeChange={(mode) => setPrefs({ sendMode: mode })}
        />
      ) : null}
    </>
  );
}
