import { useEffect, useState } from "react";
import { api, imageUrl, type Card, type Detail } from "../api";
import { longAge } from "../time";

type Props = {
  card: Card;
  cookie: string;
  messaged: boolean;
  /** "app" sends from the server; "handoff" opens Messenger. */
  sendMode: "handoff" | "app";
  onClose: () => void;
  onHide: () => void;
  onMessaged: () => void;
  onUnmessaged: () => void;
};

export default function DetailSheet({
  card,
  cookie,
  messaged,
  sendMode,
  onClose,
  onHide,
  onMessaged,
  onUnmessaged,
}: Props) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [justMessaged, setJustMessaged] = useState(messaged);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setFailed(false);
    setPhotoIndex(0);
    api
      .item(cookie, card.id)
      .then((d) => {
        if (alive) setDetail(d);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [card.id, cookie]);

  const photos = (detail?.photos?.length ? detail.photos : card.image ? [card.image] : []).filter(
    Boolean,
  );
  const sellerId = detail?.seller?.id ?? card.sellerId;

  const defaultDraft = `Hi, is this still available? (${card.title}${
    card.price ? ` · ${card.price}` : ""
  })`.trim();

  async function sendFromApp() {
    const text = (draft.trim() || defaultDraft).trim();
    if (!sellerId || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await api.message(cookie, sellerId, card.id, text);
      onMessaged();
      setJustMessaged(true);
      setDraft("");
      setSent(true);
      setConfirming(false);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Could not send.");
    } finally {
      setSending(false);
    }
  }

  function openMessenger() {
    const text = (draft.trim() || defaultDraft).trim();
    try {
      navigator.clipboard?.writeText(text).catch(() => {});
    } catch {
      /* clipboard optional */
    }
    if (sellerId) window.open(`https://m.me/${sellerId}`, "_blank", "noopener");
    else window.open(`https://www.facebook.com/marketplace/item/${card.id}`, "_blank", "noopener");
    onMessaged();
    setJustMessaged(true);
  }

  return (
    <div className="sheet" role="dialog" aria-modal="true">
      <div className="sheet-scroll">
        <div className="gallery">
          <button className="close" onClick={onClose} aria-label="Close">
            ✕
          </button>
          {photos.length ? (
            <div
              className="gallery-track"
              onScroll={(e) => {
                const el = e.currentTarget;
                setPhotoIndex(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)));
              }}
            >
              {photos.map((p) => (
                <img key={p} src={imageUrl(p) ?? ""} alt="" className="gallery-img" />
              ))}
            </div>
          ) : (
            <div className="gallery-empty" />
          )}
          {photos.length > 1 ? (
            <div className="gallery-dots">
              {photos.map((p, i) => (
                <span key={p} className={i === photoIndex ? "on" : ""} />
              ))}
            </div>
          ) : null}
        </div>

        <div className="sheet-body">
          <div className="sheet-price">{detail?.price ?? card.price ?? "—"}</div>
          <h1 className="sheet-title">{detail?.title ?? card.title}</h1>
          <div className="sheet-sub">
            {[detail?.city ?? card.city, longAge(detail?.createdTime ?? card.createdTime)]
              .filter(Boolean)
              .join(" · ")}
          </div>

          {detail?.seller?.name ? (
            <div className="seller">
              <span className="seller-name">{detail.seller.name}</span>
              {sellerId ? <span className="muted">Seller</span> : null}
            </div>
          ) : null}

          {failed ? <p className="muted">Details unavailable. Photos and price are cached from search.</p> : null}

          {detail?.description ? (
            <p className="desc">{detail.description}</p>
          ) : detail ? (
            <p className="muted">No description.</p>
          ) : (
            <div className="desc-skeleton" />
          )}

          <div className="chips">
            {detail?.sold ? <span className="chip">Sold</span> : null}
            {detail?.delivery?.length ? (
              <span className="chip">
                {detail.delivery.includes("IN_PERSON") ? "Pickup" : "Shipping"}
              </span>
            ) : null}
            <a
              className="chip link"
              href={`https://www.facebook.com/marketplace/item/${card.id}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open on Facebook
            </a>
          </div>
        </div>
      </div>

      {sendMode === "app" ? (
        <div className="composer">
          <textarea
            className="composer-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={defaultDraft}
            rows={2}
            maxLength={2000}
          />
          {sendError ? <p className="error small">{sendError}</p> : null}
        </div>
      ) : null}

      <div className="sheet-actions">
        {sendMode === "app" ? (
          <button
            className="primary grow"
            onClick={() => {
              if (!confirming) {
                setConfirming(true);
                setTimeout(() => setConfirming(false), 4000);
                return;
              }
              void sendFromApp();
            }}
            disabled={sending || sent || !sellerId}
          >
            {sent ? "Sent" : sending ? "Sending…" : confirming ? "Tap to send" : "Send"}
          </button>
        ) : (
          <button className="primary grow" onClick={openMessenger}>
            Message
          </button>
        )}
        {justMessaged ? (
          <button
            className="ghost"
            onClick={() => {
              onUnmessaged();
              setJustMessaged(false);
            }}
          >
            Unmark
          </button>
        ) : null}
        {sendMode === "app" ? (
          <button className="ghost" onClick={openMessenger}>
            Messenger
          </button>
        ) : null}
        <button className="ghost danger" onClick={onHide}>
          Hide
        </button>
      </div>
    </div>
  );
}
