import { useEffect, useState } from "react";
import type { Session } from "../api";
import { X } from "lucide-react";
import type { LibraryKind } from "./LibrarySheet";

export default function SettingsSheet({
  session,
  counts,
  sendMode,
  onSendModeChange,
  onOpenLibrary,
  onOpenChallenge,
  onClearViewed,
  onSignOut,
  onClose,
}: {
  session: Session;
  counts: Record<LibraryKind, number>;
  sendMode: "handoff" | "app";
  onSendModeChange: (mode: "handoff" | "app") => void;
  onOpenLibrary: (kind: LibraryKind) => void;
  onOpenChallenge: () => void;
  onClearViewed: () => void;
  onSignOut: () => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  /* The real numbers the web view reports, not the ones the stylesheet hopes
     for. A shell that ends short of the screen is a viewport question, and
     this line is the only place it can be read off a phone. */
  const [view, setView] = useState(() => `${window.innerWidth}×${window.innerHeight}`);
  useEffect(() => {
    const read = () => setView(`${window.innerWidth}×${window.innerHeight}`);
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(session.cookie);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="settings">
      <div className="settings-head">
        <h2>You</h2>
        <button className="close" aria-label="Close" onClick={onClose}>
          <X size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
      <div className="settings-scroll">
        <div className="stat-row">
          {(["viewed", "messaged", "pinned", "hidden"] as LibraryKind[]).map((kind) => (
            <button key={kind} className="stat" onClick={() => onOpenLibrary(kind)}>
              <span className="stat-value">{counts[kind]}</span>
              <span className="stat-label">{kind}</span>
            </button>
          ))}
        </div>

        <div className="row">
          <div className="row-main">
            <div className="row-title">{session.name || "Facebook session"}</div>
            <div className="row-sub">
              {session.userId ? `ID ${session.userId}` : "Connected"}
              {session.city ? ` · ${session.city}` : ""}
            </div>
          </div>
          <button className="ghost small" onClick={copyToken}>
            {copied ? "Copied" : "Copy token"}
          </button>
        </div>

        <div className="row column">
          <div className="row-title">Sending</div>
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
          <div className="row-sub">
            {sendMode === "handoff"
              ? "Opens Messenger with the text copied."
              : "The server sends through Messenger for you."}
          </div>
        </div>

        <button className="ghost wide" onClick={onOpenChallenge}>
          Security check
        </button>
        <button className="ghost wide" onClick={onClearViewed}>
          Clear viewed history
        </button>
        <button className="ghost wide danger" onClick={onSignOut}>
          Sign out
        </button>

        <p className="fineprint">
          Add to Home Screen from Safari's share sheet to run it like an app.
        </p>
        <p className="fineprint version">
          Marketplace Lite {__APP_VERSION__} · {view}
        </p>
      </div>
    </div>
  );
}
