import { imageUrl, type Card } from "../api";
import { shortAge } from "../time";

type Props = {
  card: Card;
  viewed: boolean;
  messaged: boolean;
  onOpen: () => void;
  index: number;
};

export default function ListingCard({ card, viewed, messaged, onOpen, index }: Props) {
  return (
    <button
      className={`card${viewed ? " is-viewed" : ""}${messaged ? " is-messaged" : ""}`}
      onClick={onOpen}
      style={{ animationDelay: `${Math.min(index, 12) * 18}ms` }}
    >
      <div className="thumb">
        {card.image ? (
          <img src={imageUrl(card.image) ?? ""} alt="" loading="lazy" decoding="async" />
        ) : (
          <div className="thumb-empty" />
        )}
        <span className="age">{shortAge(card.createdTime)}</span>
        {messaged ? <span className="pill">Messaged</span> : null}
        {viewed && !messaged ? <span className="dot" aria-label="viewed" /> : null}
        {card.sold ? <span className="sold">Sold</span> : null}
      </div>
      <div className="meta">
        <div className="price">{card.price ?? "—"}</div>
        <div className="title">{card.title}</div>
        {card.city ? <div className="city">{card.city}</div> : null}
      </div>
    </button>
  );
}
