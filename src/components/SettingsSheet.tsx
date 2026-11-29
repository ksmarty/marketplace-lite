import { imageUrl, type Session } from "../api";
import type { HiddenEntry } from "../store";

type Props = {
  session: Session;
  hidden: Record<string, HiddenEntry>;
  viewedCount: number;
  messagedCount: number;
  onUnhide: (id: string) => void;
  onClearViewed: () => void;
  onSignOut: () => void;
  onClose: () => void;
  sendMode: "handoff" | "app";
  onSendModeChange: (mode: "handoff" | "app") => void;
};

export default function SettingsSheet({
  session,
  hidden,
  viewedCount,
  messagedCount,
  onUnhide,
  onClearViewed,
  onSignOut,
  onClose,
  sendMode,
  onSendModeChange,
}: Props) {
  const hiddenEntries = Object.entries(hidden).sort((a, b) => b[1].at - a[1].at);

  return (
    <div className="settings" role="dialog" aria-modal="true">
      <div className="settings-head">
        <h2>You</h2>
        <button className="close flat" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>

      <div className="settings-scroll">
        <div className="stat-row">
          <div className="stat">
            <strong>{viewedCount}</strong>
            <span>viewed</span>
          </div>
          <div className="stat">
            <strong>{messagedCount}</strong>
            <span>messaged</span>
          </div>
          <div className="stat">
            <strong>{hiddenEntries.length}</strong>
            <span>hidden</span>
          </div>
        </div>

        <div className="row">
          <div>
            <div className="row-title">{session.name || "Facebook session"}</div>
            <div className="muted small">
              {session.userId ? `ID ${session.userId}` : "Connected"}
              {session.city ? ` · ${session.city}` : ""}
            </div>
          </div>
        </div>

        <div className="section-title">Hidden listings</div>
        {hiddenEntries.length === 0 ? (
          <p className="muted small">None yet.</p>
        ) : (
          <ul className="hidden-list">
            {hiddenEntries.map(([id, entry]) => (
              <li key={id}>
                {entry.image ? (
                  <img src={imageUrl(entry.image) ?? ""} alt="" />
                ) : (
                  <div className="thumb-empty" />
                )}
                <div className="hidden-meta">
                  <div className="row-title">{entry.title}</div>
                  <div className="muted small">{entry.price ?? ""}</div>
                </div>
                <button className="ghost small" onClick={() => onUnhide(id)}>
                  Unhide
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="row">
          <div>
            <div className="row-title">Sending</div>
            <div className="muted small">
              {sendMode === "app"
                ? "The server sends through Messenger for you."
                : "Opens Messenger with the text copied."}
            </div>
          </div>
        </div>
        <div className="segmented wide">
          <button
            className={sendMode === "handoff" ? "on" : ""}
            onClick={() => onSendModeChange("handoff")}
          >
            Hand off
          </button>
          <button
            className={sendMode === "app" ? "on" : ""}
            onClick={() => onSendModeChange("app")}
          >
            Send from app
          </button>
        </div>

        <button className="ghost wide" onClick={onClearViewed}>
          Clear viewed history
        </button>
        <button className="ghost wide danger" onClick={onSignOut}>
          Sign out
        </button>
        <p className="fineprint">
          Add to Home Screen from Safari’s share sheet to run it like an app.
        </p>
      </div>
    </div>
  );
}
