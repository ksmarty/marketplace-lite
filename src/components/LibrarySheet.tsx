import { X } from "lucide-react";
import { imageUrl } from "../api";
import type { Saved } from "../store";
import { shortAge } from "../time";

export type LibraryKind = "viewed" | "messaged" | "pinned" | "hidden";

const TITLES: Record<LibraryKind, string> = {
  viewed: "Viewed",
  messaged: "Messaged",
  pinned: "Pinned",
  hidden: "Hidden",
};

const EMPTY: Record<LibraryKind, string> = {
  viewed: "Nothing viewed yet.",
  messaged: "No conversations yet.",
  pinned: "Nothing pinned yet. Tap the star on a listing.",
  hidden: "Nothing hidden.",
};

export default function LibrarySheet({
  kind,
  entries,
  onClose,
  onOpen,
  onUnhide,
  onHideAll,
}: {
  kind: LibraryKind;
  entries: { id: string; entry: Saved }[];
  onClose: () => void;
  onOpen: (id: string) => void;
  onUnhide: (id: string) => void;
  onHideAll?: () => void;
}) {
  return (
    <div className="settings">
      <div className="settings-head">
        <h2>{TITLES[kind]}</h2>
        <div className="settings-head-actions">
          {onHideAll && entries.length ? (
            <button className="ghost small" onClick={onHideAll}>
              Hide all
            </button>
          ) : null}
          <button className="close" aria-label="Close" onClick={onClose}>
            <X size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="settings-scroll">
        {entries.length === 0 ? (
          <p className="notice inline">{EMPTY[kind]}</p>
        ) : (
          <div className="library">
            {entries.map(({ id, entry }) => (
              <div key={id} className="lib-row">
                <button className="lib-main" onClick={() => onOpen(id)}>
                  <span className="lib-thumb">
                    {entry.image ? <img src={imageUrl(entry.image) || ""} alt="" loading="lazy" /> : null}
                  </span>
                  <span className="lib-meta">
                    <span className="lib-price">{entry.price || "Free"}</span>
                    <span className="lib-title">{entry.title || "Listing"}</span>
                    <span className="lib-sub">
                      {entry.city || ""}
                      {entry.at ? `${entry.city ? " · " : ""}${shortAge(Math.floor(entry.at / 1000))}` : ""}
                    </span>
                  </span>
                </button>
                {kind === "hidden" ? (
                  <button className="ghost small" onClick={() => onUnhide(id)}>
                    Unhide
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
