import { useEffect, useRef, useState } from "react";
import { api, imageUrl, type Card, type Detail } from "../api";
import { longAge } from "../time";
import { knownThread, rememberThread } from "../threadCache";
import PhotoViewer from "./PhotoViewer";

function ratingStars(average: number) {
  const rounded = Math.round(average);
  return "★★★★★".slice(0, rounded).padEnd(5, "☆");
}

/**
 * Opens the location in a map app. Google Maps' own URL opens a browser tab
 * first, which on iOS shows as a black flash, so the app's scheme is tried
 * first and the web link only used when nothing took over.
 */
function openMapsApp(lat: number, lon: number) {
  const web = `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
  const iOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (!iOS) {
    window.open(web, "_blank", "noopener");
    return;
  }
  let left = false;
  const onHide = () => {
    left = true;
  };
  document.addEventListener("visibilitychange", onHide, { once: true });
  window.location.href = `comgooglemaps://?q=${lat},${lon}&zoom=13`;
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onHide);
    if (!left && !document.hidden) window.location.href = web;
  }, 1400);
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
  onSwipe: (direction: 1 | -1) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const defaultDraft = "Hi, is this still available?";
  const [draft, setDraft] = useState(defaultDraft);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const gallery = useRef<HTMLDivElement | null>(null);
  const sellerId = detail?.seller?.id || card.sellerId || "";
  const onMessagedRef = useRef(onMessaged);
  onMessagedRef.current = onMessaged;
  const touch = useRef<{ x: number; y: number; fromGallery: boolean } | null>(null);
  // A thread opened outside the app leaves no flag in any data we can read, so
  // the listing is asked about once, in the background, and marked on a yes.
  useEffect(() => {
    if (messaged || sent || !card.id) return;
    const cached = knownThread(card.id);
    if (cached) {
      onMessagedRef.current(sellerId || null);
      return;
    }
    if (cached === false) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .threadCheck(cookie, card.id, sellerId)
        .then((res) => {
          if (typeof res?.messaged !== "boolean") return;
          rememberThread(card.id, res.messaged);
          if (alive && res.messaged) onMessagedRef.current(sellerId || null);
        })
        .catch(() => {});
    }, 900);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [card.id, sellerId, messaged, sent, cookie]);
  // A prefilled message is a convenience, not a decision: an unedited one asks
  // before it goes out, an edited one does not.
  const edited = draft.trim() !== defaultDraft.trim();
  const wasMessaged = messaged || sent;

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

  const photos = detail?.photos?.length ? detail.photos : card.image ? [card.image] : [];
  const place = detail?.place || card.place || card.city || "";
  const canSend = sendMode === "app" && !sent;

  const submitSend = async () => {
    // The seller id comes from the card, so a tap does not have to wait for the
    // detail request — only the confirm step is armed here.
    if (!sellerId) {
      setSendError("This listing has no seller to message.");
      return;
    }
    if (!edited && !confirming) {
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
    if (sellerId) {
      openMessengerApp(sellerId);
      onMessaged(sellerId);
    }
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
            {place && card.createdTime ? " · " : ""}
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
                tabIndex={-1}
                referrerPolicy="no-referrer-when-downgrade"
                src={`https://www.google.com/maps?q=${detail.coords.lat},${detail.coords.lon}&z=13&output=embed`}
              />
              <button
                type="button"
                className="map-open"
                aria-label="Open in Maps"
                onClick={() => openMapsApp(detail.coords!.lat, detail.coords!.lon)}
              >
                <span className="map-pin">
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 21s7-6.1 7-11a7 7 0 10-14 0c0 4.9 7 11 7 11z" />
                    <circle cx="12" cy="10" r="2.6" />
                  </svg>
                </span>
                Open in Maps
              </button>
            </div>
          ) : null}

          {messaged || sent ? (
            <div className="messaged-note">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M4 5.5h16a1.5 1.5 0 011.5 1.5v9A1.5 1.5 0 0119.5 17H9l-5 4v-4H4A1.5 1.5 0 012.5 15.5V7A1.5 1.5 0 014 5.5z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
              You messaged this seller
            </div>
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

        {canSend ? (
          <button
            className="primary grow"
            disabled={sending}
            onClick={submitSend}
            aria-busy={sending}
          >
            {sending ? (
              <span className="spinner light" />
            ) : confirming ? (
              "Send as is?"
            ) : wasMessaged ? (
              "Send again"
            ) : (
              "Send"
            )}
          </button>
        ) : (
          <button
            className="primary grow"
            onClick={handOff}
            disabled={!sellerId}
          >
            {wasMessaged ? "Open chat" : "Message"}
          </button>
        )}
        {canSend && wasMessaged && sellerId ? (
          <button className="ghost small" onClick={handOff}>
            Open chat
          </button>
        ) : null}
      </div>

      {zoomed && photos.length ? (
        <PhotoViewer
          photos={photos}
          startIndex={Math.min(photoIndex, photos.length - 1)}
          title={detail?.title || card.title}
          onClose={() => setZoomed(false)}
        />
      ) : null}
    </div>
  );
}
