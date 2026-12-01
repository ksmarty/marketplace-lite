import { useEffect, useState } from "react";
import type { Session } from "../api";
import { X } from "lucide-react";
import type { LibraryKind } from "./LibrarySheet";

/* What the viewport says it is, and the box the app lays itself out in. They
   should match; when they do not, the phone came back short and this line says
   so. It is the difference between a short web view and a layout bug. */
function readView() {
  // Every number that decides how tall the app is, on one line: the viewport
  // it reports, the box it lays itself out in, the screen behind it, and the
  // two safe-area insets. A band of empty screen is always one of these being
  // smaller than `s`, and reading them off the phone is faster than guessing.
  const style = getComputedStyle(document.documentElement);
  const num = (name: string, fallback = 0) =>
    parseInt(style.getPropertyValue(name).trim(), 10) || fallback;
  const box = num("--app-height", window.innerHeight);
  const visual = Math.round(window.visualViewport?.height ?? 0);
  return (
    `${window.innerWidth}×${window.innerHeight} · box ${box}` +
    ` · s${Math.round(window.screen.height) || box} v${visual}` +
    ` t${num("--safe-top")} b${num("--safe-bottom")}`
  );
}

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
  /* Two numbers, not one: what the viewport says it is, and the box the app
     actually lays itself out in. They should match. If they do not, the phone
     is the one that came back short and the line says so — which is the whole
     difference between a short web view and a layout bug. */
  const [view, setView] = useState(readView);
  useEffect(() => {
    const update = () => setView(readView());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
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
