import { Check, EyeOff, MapPin, MessageSquare, Share2, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, imageUrl, type Card, type Detail } from "../api";
import { longAge } from "../time";
import { rememberThread } from "../threadCache";
import PhotoViewer from "./PhotoViewer";

function ratingStars(average: number) {
  const rounded = Math.round(average);
  return "★★★★★".slice(0, rounded).padEnd(5, "☆");
}

/**
 * The map is a picture of the place, not a second app: the tap lands on an
 * anchor, so iOS resolves Google Maps' universal link straight into the app.
 * Letting the embed itself answer the click opened a blank tab first, which
 * then redirected — the black flash.
 */
function mapsLink(lat: number, lon: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

function embedLink(lat: number, lon: number) {
  return `https://www.google.com/maps?q=${lat},${lon}&z=13&output=embed`;
}

function chatLink() {
  // Marketplace conversations are their own inbox, not the Messenger DM thread
  // for the seller's profile — which is why m.me/<sellerId> landed on a profile.
  // No per-thread id is exposed anywhere we can read: the item payload carries
  // only `all_message_threads:{is_empty}`, the open Messenger dock contains no
  // link to itself, and /messages/t/ is client-rendered. So hand off to the
  // Marketplace inbox in the Facebook app, which is one tap from the thread.
  // A same-tab link is what lets iOS resolve the universal link into the app;
  // target="_blank" is what left the PWA on a blank page.
  return "https://www.facebook.com/marketplace/inbox/";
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
  const [dialog, setDialog] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const gallery = useRef<HTMLDivElement | null>(null);
  const sellerId = detail?.seller?.id || card.sellerId || "";
  const onMessagedRef = useRef(onMessaged);
  onMessagedRef.current = onMessaged;
  const touch = useRef<{ x: number; y: number; fromGallery: boolean } | null>(null);
  // iOS sizes a fixed overlay from the layout viewport, which can be shorter
  // than the part of the screen the user can see. Pinning the foot to the
  // viewport and padding the scroller by its measured height keeps the action
  // bar on the bottom edge instead of leaving a band of empty space below it.
  const foot = useRef<HTMLDivElement | null>(null);
  const [footHeight, setFootHeight] = useState(0);
  useEffect(() => {
    const node = foot.current;
    if (!node) return undefined;
    const measure = () => setFootHeight(node.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // The draft lives in the dialog: the listing itself never carries a box that
  // can fire a send by accident.
  const wasMessaged = messaged || sent;

  useEffect(() => {
    let live = true;
    setDetail(null);
    api
      .item(cookie, card.id)
      .then((next) => {
        if (!live) return;
        setDetail(next);
        // The item payload knows whether a thread exists — including threads
        // started outside this app — so the answer costs no extra request.
        if (typeof next?.messaged === "boolean") {
          rememberThread(card.id, next.messaged);
          if (next.messaged) onMessagedRef.current(next.seller?.id ?? sellerId ?? null);
        }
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
    setSending(true);
    setSendError(null);
    try {
      await api.message(cookie, sellerId, card.id, draft);
      setSent(true);
      setDialog(false);
      onMessaged(sellerId);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Could not send that.");
    } finally {
      setSending(false);
    }
  };

  const shareListing = async () => {
    const url = `https://www.facebook.com/marketplace/item/${card.id}/`;
    const title = [card.title, card.price].filter(Boolean).join(" · ");
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        /* the sheet was dismissed, or share is not allowed here */
      }
    }
    try {
      await navigator.clipboard?.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setSendError("Could not share that listing.");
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
        <div className="sheet-bar-stack">
          <button
            className={`icon-btn${pinned ? " on" : ""}`}
            aria-label={pinned ? "Unpin listing" : "Pin listing"}
            onClick={onPin}
          >
            <Star size={18} strokeWidth={1.9} fill={pinned ? "currentColor" : "none"} aria-hidden="true" />
          </button>
          <button
            className={`icon-btn${copied ? " on" : ""}`}
            aria-label={copied ? "Link copied" : "Share listing"}
            onClick={shareListing}
          >
            {copied ? (
              <Check size={18} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Share2 size={18} strokeWidth={1.9} aria-hidden="true" />
            )}
          </button>
        </div>
        <button className="close" aria-label="Close listing" onClick={onClose}>
          <X size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      <div
        className="sheet-scroll"
        style={footHeight ? { paddingBottom: footHeight + 12 } : undefined}
      >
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

          {detail ? null : (
            <div className="detail-loading" aria-live="polite">
              <span className="spinner" />
              Loading
            </div>
          )}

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
            <div className="map-wrap">
              <div className="map">
                <iframe
                  title={`Map of ${place || "the listing"}`}
                  loading="lazy"
                  tabIndex={-1}
                  referrerPolicy="no-referrer-when-downgrade"
                  src={embedLink(detail.coords.lat, detail.coords.lon)}
                />
                <a
                  className="map-hit"
                  href={mapsLink(detail.coords.lat, detail.coords.lon)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${place || "this location"} in Google Maps`}
                >
                  <span className="map-open">
                    <span className="map-pin">
                      <MapPin size={13} strokeWidth={2} aria-hidden="true" />
                    </span>
                    Open in Maps
                  </span>
                </a>
              </div>
              <div className="map-note">
                {detail.coords.source === "listing" ? "Seller's area" : "City centre"}
                <span className="map-note-dim">
                  {detail.coords.source === "listing" ? " · approximate" : " · no exact pin shared"}
                </span>
              </div>
            </div>
          ) : null}

          {messaged || sent ? (
            <div className="messaged-note">
              <MessageSquare size={14} strokeWidth={1.9} aria-hidden="true" />
              You messaged this seller
            </div>
          ) : null}
        </div>
      </div>

      <div className="sheet-foot" ref={foot}>

      <div className="sheet-actions">
        <button className="icon-btn" aria-label="Hide listing" onClick={onHide}>
          <EyeOff size={18} strokeWidth={1.9} aria-hidden="true" />
        </button>

        {canSend || (!sellerId && !detail) ? (
          <button
            className="primary grow"
            disabled={!sellerId}
            onClick={() => setDialog(true)}
          >
            {wasMessaged ? "Send again" : "Message"}
          </button>
        ) : (
          <a
            className="primary grow"
            href={chatLink()}
            onClick={() => onMessaged(sellerId)}
          >
            Open chat
          </a>
        )}
      </div>
      </div>

      {dialog ? (
        <div className="dialog-backdrop" onClick={() => setDialog(false)}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Message the seller"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-title">Message {detail?.seller?.name || "seller"}</div>
            <textarea
              className="composer-input"
              rows={3}
              maxLength={2000}
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write a message"
            />
            {sendError ? <div className="error">{sendError}</div> : null}
            <div className="dialog-actions">
              <a
                className="ghost small"
                href={chatLink()}
                onClick={() => onMessaged(sellerId)}
              >
                Open chat
              </a>
              <button className="ghost small" onClick={() => setDialog(false)}>
                Cancel
              </button>
              <button className="primary" disabled={sending || !draft.trim()} onClick={submitSend}>
                {sending ? <span className="spinner light" /> : "Send"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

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
