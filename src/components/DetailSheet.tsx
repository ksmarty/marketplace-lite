import { useCallback, useEffect, useRef, useState } from "react";
import { api, imageUrl, type Card, type Detail, type Thread } from "../api";
import { longAge } from "../time";
import PhotoViewer from "./PhotoViewer";
import { useBrowserNote } from "../useBrowserNote";

function ratingStars(average: number) {
  const rounded = Math.round(average);
  return "★★★★★".slice(0, rounded).padEnd(5, "☆");
}

function openMessengerApp(sellerId: string) {
  const web = `https://m.me/${sellerId}`;
  const iOS = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  if (!iOS) {
    window.open(web, "_blank", "noopener");
    return;
  }
  // A standalone PWA cannot open the app over https, so try the URL scheme
  // first and fall back to the web thread if nothing took over.
  let left = false;
  const onHide = () => {
    left = true;
  };
  document.addEventListener("visibilitychange", onHide, { once: true });
  window.location.href = `fb-messenger://user-thread/${sellerId}`;
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onHide);
    if (!left && !document.hidden) window.location.href = web;
  }, 1400);
}

const threadMemo = new Map<string, Thread>();

export default function DetailSheet({
  card,
  cookie,
  messaged,
  sendMode,
  pinned,
  onClose,
  onHide,
  onPin,
  onMessaged,
  onUnmessaged,
  onSwipe,
}: {
  card: Card;
  cookie: string;
  messaged: boolean;
  sendMode: "handoff" | "app";
  pinned: boolean;
  onClose: () => void;
  onHide: () => void;
  onPin: () => void;
  onMessaged: (sellerId: string | null) => void;
  onUnmessaged: () => void;
  onSwipe: (direction: 1 | -1) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [draft, setDraft] = useState(
    `Hi, is this still available? (${card.title}${card.price ? ` · ${card.price}` : ""})`,
  );
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [threadState, setThreadState] = useState<"idle" | "loading" | "done">("idle");
  const browserNote = useBrowserNote(threadState === "loading");
  const gallery = useRef<HTMLDivElement | null>(null);
  const sellerId = detail?.seller?.id || card.sellerId || "";
  const touch = useRef<{ x: number; y: number; fromGallery: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    api
      .item(cookie, card.id)
      .then((next) => {
        if (live) setDetail(next);
      })
      .catch(() => {
        /* the card data already shown is enough */
      });
    return () => {
      live = false;
    };
  }, [cookie, card.id]);

  const loadThread = useCallback(() => {
    if (!cookie || !messaged) return;
    // A thread read drives a real browser, so remember the answer for the tab's
    // lifetime and re-opening the same listing is instant.
    const memoKey = `${card.id}:${card.sellerId || ""}`;
    const remembered = threadMemo.get(memoKey);
    if (remembered) {
      setThread(remembered);
      setThreadState("done");
      return;
    }
    setThreadState("loading");
    api
      .thread(cookie, card.id, card.sellerId || "")
      .then((next) => {
        threadMemo.set(`${card.id}:${card.sellerId || ""}`, next);
        setThread(next);
        setThreadState("done");
      })
      .catch(() => setThreadState("done"));
  }, [cookie, messaged, card.id, sellerId]);

  useEffect(() => {
    loadThread();
  }, [loadThread]);

  const photos = detail?.photos?.length ? detail.photos : card.image ? [card.image] : [];
  const place = detail?.place || card.city || "";
  const km = card.km ? `${card.km} km · ` : "";
  const canSend = sendMode === "app" && !messaged && !sent;

  const submitSend = async () => {
    // The seller id comes from the card, so a tap does not have to wait for the
    // detail request — only the confirm step is armed here.
    if (!sellerId) {
      setSendError("This listing has no seller to message.");
      return;
    }
    if (!confirming) {
      setConfirming(true);
      window.setTimeout(() => setConfirming(false), 4000);
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      await api.message(cookie, sellerId, card.id, draft);
      setSent(true);
      onMessaged(sellerId);
      loadThread();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Could not send that.");
    } finally {
      setSending(false);
      setConfirming(false);
    }
  };

  const handOff = () => {
    const text = draft.trim();
    if (text) navigator.clipboard?.writeText(text).catch(() => {});
    if (sellerId) openMessengerApp(sellerId);
  };

  const scrollToPhoto = (next: number) => {
    setPhotoIndex(next);
    const track = gallery.current;
    if (track) track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
  };

  return (
    <div
      className="sheet"
      onTouchStart={(e) => {
        const t = e.touches[0];
        touch.current = {
          x: t.clientX,
          y: t.clientY,
          fromGallery: Boolean((e.target as HTMLElement).closest(".gallery")),
        };
      }}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start || start.fromGallery || zoomed) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.8) {
          onSwipe(dx < 0 ? 1 : -1);
        }
      }}
    >
      <div className="sheet-bar">
        <button
          className={`icon-btn${pinned ? " on" : ""}`}
          aria-label={pinned ? "Unpin listing" : "Pin listing"}
          onClick={onPin}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z"
              fill={pinned ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button className="close" aria-label="Close listing" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="sheet-scroll">
        <div className="gallery">
          <div
            className="gallery-track"
            ref={gallery}
            onScroll={(e) => {
              const el = e.currentTarget;
              const next = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
              if (next !== photoIndex) setPhotoIndex(next);
            }}
          >
            {photos.length ? (
              photos.map((p, i) => (
                <button
                  key={p + i}
                  className="gallery-img"
                  onClick={() => setZoomed(true)}
                  aria-label="Zoom photo"
                >
                  <img src={imageUrl(p) || ""} alt="" loading={i === 0 ? "eager" : "lazy"} />
                </button>
              ))
            ) : (
              <div className="gallery-empty" />
            )}
          </div>
          {photos.length > 1 ? (
            <div className="gallery-dots">
              {photos.map((p, i) => (
                <span key={p + i} className={i === photoIndex ? "on" : ""} />
              ))}
            </div>
          ) : null}
          {photos.length ? (
            <span className="gallery-hint">
              {photos.length > 1 ? `${photoIndex + 1}/${photos.length}` : "Tap to zoom"}
            </span>
          ) : null}
        </div>

        <div className="sheet-body">
          <div className="sheet-price">{detail?.price || card.price || "Free"}</div>
          <h1 className="sheet-title">{detail?.title || card.title}</h1>
          <div className="sheet-sub">
            {place}
            {place ? " · " : ""}
            {km}
            {card.createdTime ? longAge(card.createdTime) : ""}
          </div>

          <div className="seller">
            <div className="seller-name">{detail?.seller?.name || card.sellerName || "Seller"}</div>
            {detail?.rating ? (
              <div className="seller-rating">
                <span className="stars">{ratingStars(detail.rating.average)}</span>
                {detail.rating.average.toFixed(1)}
                {detail.rating.count ? ` (${detail.rating.count})` : ""}
              </div>
            ) : (
              <div className="seller-rating muted">No seller ratings</div>
            )}
          </div>

          {detail?.description ? (
            <p className="desc">{detail.description}</p>
          ) : (
            <div className={`desc${detail ? "" : " desc-skeleton"}`}>
              {detail ? "No description." : ""}
            </div>
          )}

          <div className="chips">
            {card.sold ? <span className="chip static">Sold</span> : null}
            {(detail?.delivery || []).map((d) => (
              <span key={d} className="chip static">
                {d === "IN_PERSON" ? "Pickup" : d === "SHIPPING_OFFSITE" ? "Shipping" : "Drop-off"}
              </span>
            ))}
            <a
              className="chip link"
              href={`https://www.facebook.com/marketplace/item/${card.id}/`}
              target="_blank"
              rel="noreferrer"
            >
              On Facebook
            </a>
          </div>

          {detail?.coords ? (
            <div className="map">
              <iframe
                title="Location"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                src={`https://www.google.com/maps?q=${detail.coords.lat},${detail.coords.lon}&z=13&output=embed`}
              />
            </div>
          ) : null}

          {messaged || sent ? (
            <section className="thread">
              <div className="section-title">Conversation</div>
              {threadState === "loading" ? (
                <div className="thread-loading">
                  <span className="spinner" />
                  {browserNote || "Loading messages…"}
                </div>
              ) : thread?.messages?.length ? (
                thread.messages.map((m, i) => (
                  <div key={i} className={`bubble${m.mine ? " mine" : ""}`}>
                    <span className="bubble-text">{m.text}</span>
                    <span className="bubble-time">{m.time}</span>
                  </div>
                ))
              ) : (
                <div className="thread-loading">
                  {threadState === "done"
                    ? "Messages stay in Messenger — open it to read the thread."
                    : ""}
                </div>
              )}
            </section>
          ) : null}
        </div>
      </div>

      {canSend ? (
        <div className="composer">
          <textarea
            className="composer-input"
            rows={2}
            maxLength={2000}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setConfirming(false);
            }}
            placeholder="Write a message"
          />
          {sendError ? <div className="error">{sendError}</div> : null}
        </div>
      ) : null}

      <div className="sheet-actions">
        <div className="icon-group">
          <button
            className="icon-btn"
            aria-label={messaged ? "Unmark as messaged" : "Mark as messaged"}
            onClick={() => (messaged ? onUnmessaged() : onMessaged(sellerId))}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M4 5.5h16a1.5 1.5 0 011.5 1.5v9A1.5 1.5 0 0119.5 17H9l-5 4v-4H4A1.5 1.5 0 012.5 15.5V7A1.5 1.5 0 014 5.5z"
                fill={messaged ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button className="icon-btn" aria-label="Hide listing" onClick={onHide}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0112 6c5 0 9 4.5 9 6a11 11 0 01-2.3 3M6.3 8.2A14 14 0 003 12c0 1.5 4 6 9 6a9.7 9.7 0 003.6-.7"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {canSend ? (
          <button
            className="primary grow"
            disabled={sending}
            onClick={submitSend}
            aria-busy={sending}
          >
            {sending ? <span className="spinner light" /> : confirming ? "Tap to send" : sent ? "Sent" : "Send"}
          </button>
        ) : (
          <button className="primary grow" onClick={handOff}>
            {sent || messaged ? "Open Messenger" : "Message"}
          </button>
        )}
        {canSend && card.sellerId ? (
          <button className="ghost small" onClick={handOff} aria-label="Open Messenger">
            Messenger
          </button>
        ) : null}
      </div>

      {zoomed && photos.length ? (
        <PhotoViewer
          photos={photos}
          index={Math.min(photoIndex, photos.length - 1)}
          title={detail?.title || card.title}
          onClose={() => setZoomed(false)}
          onIndex={scrollToPhoto}
        />
      ) : null}
    </div>
  );
}
