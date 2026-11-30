import { Eye, MessageSquare, Star } from "lucide-react";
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
      data-id={card.id}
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
        {messaged || viewed ? (
          <div className="badges">
            {messaged ? (
              <span className="badge msg" aria-label="Messaged" title="Messaged">
                <MessageSquare size={13} strokeWidth={2.2} aria-hidden="true" />
              </span>
            ) : null}
            {viewed ? (
              <span className="badge seen" aria-label="Viewed" title="Viewed">
                <Eye size={13} strokeWidth={2.2} aria-hidden="true" />
              </span>
            ) : null}
          </div>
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
        <Star size={17} strokeWidth={1.9} fill={pinned ? "currentColor" : "none"} aria-hidden="true" />
      </button>
      <div className="meta">
        <div className="price">{card.price || "Free"}</div>
        <div className="title">{card.title}</div>
        <div className="city">{where}</div>
      </div>
    </div>
  );
}
