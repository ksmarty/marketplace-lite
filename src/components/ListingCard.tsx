import { imageUrl, type Card } from "../api";
import { shortAge } from "../time";

export default function ListingCard({
  card,
  index = 0,
  viewed,
  messaged,
  pinned,
  onOpen,
  onPin,
}: {
  card: Card;
  index?: number;
  viewed: boolean;
  messaged: boolean;
  pinned: boolean;
  onOpen: () => void;
  onPin: () => void;
}) {
  const src = imageUrl(card.image);
  const where =
    card.area && card.area !== card.city ? card.area : card.place || card.city || "";
  return (
    <div
      className={[
        "card",
        viewed ? "is-viewed" : "",
        messaged ? "is-messaged" : "",
        card.sold ? "is-sold" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      role="button"
      tabIndex={0}
      style={{ animationDelay: `${Math.min(index, 12) * 18}ms` }}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="thumb">
        {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <span className="thumb-empty" />}
        {card.createdTime ? <span className="age">{shortAge(card.createdTime)}</span> : null}
        {messaged ? <span className="pill">Messaged</span> : null}
        {viewed ? (
          <span className="seen">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.5 12s3.6-6.5 9.5-6.5S21.5 12 21.5 12s-3.6 6.5-9.5 6.5S2.5 12 2.5 12z" />
              <circle cx="12" cy="12" r="2.6" />
            </svg>
            Seen
          </span>
        ) : null}
        {card.sold ? <span className="sold">Sold</span> : null}
      </div>
      <button
        type="button"
        className={`star${pinned ? " on" : ""}`}
        aria-label={pinned ? "Unpin" : "Pin"}
        onClick={(e) => {
          e.stopPropagation();
          onPin();
        }}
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
      <div className="meta">
        <div className="price">{card.price || "Free"}</div>
        <div className="title">{card.title}</div>
        <div className="city">
          {where}
          {card.km ? ` · ${card.km} km` : ""}
        </div>
      </div>
    </div>
  );
}
