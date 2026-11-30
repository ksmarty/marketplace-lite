import { RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, challengeShot, type ChallengePage } from "../api";

/**
 * Facebook's security check, driven from the phone.
 *
 * The check is a page a person has to look at and click, and the app's browser
 * is headless on the server — so the server sends us a picture of the page and
 * this sheet sends our taps back. Nothing here is magic: if the automatic press
 * does not work, the user is looking at the real thing and can act on it.
 */
export default function ChallengeSheet({
  cookie,
  onClose,
  onSolved,
}: {
  cookie: string;
  onClose: () => void;
  onSolved: (cookie: string) => void;
}) {
  const [page, setPage] = useState<ChallengePage | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  // A plain snapshot can catch the check while it is still drawing its form.
  // This flag asks the server to wait for the page to settle before shooting.
  const [fresh, setFresh] = useState(false);
  const shot = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    let alive = true;
    setBusy("open");
    api.challenge
      .open(cookie)
      .then((res) => {
        if (alive) setPage(res.page);
      })
      .catch((err) => {
        if (alive) setNote(err.message);
      })
      .finally(() => {
        if (alive) {
          setBusy(null);
          setTick((t) => t + 1);
        }
      });
    return () => {
      alive = false;
    };
  }, [cookie]);

  const apply = useCallback((next: ChallengePage | null) => {
    if (!next) return;
    setPage(next);
    setFresh(false);
    setTick((t) => t + 1);
  }, []);

  const click = useCallback(
    async (clientX: number, clientY: number) => {
      const img = shot.current;
      if (!img || !page) return;
      const rect = img.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((clientX - rect.left) / rect.width) * page.width;
      const y = ((clientY - rect.top) / rect.height) * page.height;
      setBusy("click");
      setNote(null);
      try {
        const res = await api.challenge.input(page.id, { kind: "click", x, y });
        apply(res.page);
      } catch (err) {
        setNote((err as Error).message);
      } finally {
        setBusy(null);
      }
    },
    [apply, page],
  );

  const send = useCallback(
    async (kind: "type" | "key", text: string) => {
      if (!page) return;
      setBusy(kind);
      setNote(null);
      try {
        const res = await api.challenge.input(page.id, { kind, text });
        apply(res.page);
        if (kind === "type") setTyped("");
      } catch (err) {
        setNote((err as Error).message);
      } finally {
        setBusy(null);
      }
    },
    [apply, page],
  );

  const auto = useCallback(async () => {
    if (!page) return;
    setBusy("auto");
    setNote(null);
    try {
      const res = await api.challenge.auto(page.id);
      apply(res.page);
      setNote(
        res.page.pressed?.length
          ? `Pressed: ${res.page.pressed.join(", ")}`
          : "Nothing I could press — it needs you.",
      );
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  }, [apply, page]);

  const check = useCallback(async () => {
    if (!page) return;
    setBusy("check");
    setNote(null);
    try {
      const res = await api.challenge.check(page.id);
      if (res.cleared) {
        onSolved(res.cookie);
        onClose();
      } else {
        apply(res.page);
        setNote("Still asking for the check.");
      }
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  }, [apply, onClose, onSolved, page]);

  return (
    <div className="settings">
      <div className="settings-head">
        <h2>Security check</h2>
        <button className="close" aria-label="Close" onClick={onClose}>
          <X size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      <div className="settings-scroll">
        <p className="fineprint">
          This is the page Facebook is showing the server. Tap it to click.
        </p>

        <div className="shot-wrap">
          {page ? (
            <img
              ref={shot}
              className="shot"
              alt="Facebook security check"
              src={challengeShot(page.id, tick, fresh)}
              onClick={(event) => {
                if (busy) return;
                click(event.clientX, event.clientY);
              }}
            />
          ) : (
            <div className="shot placeholder">
              <span className="spinner" />
            </div>
          )}
        </div>

        {page?.checkpoint ? (
          <p className="fineprint">
            {page.title || "Facebook"} — the buttons above are part of the picture, so tap them.
          </p>
        ) : null}

        <div className="shot-type">
          <input
            className="search-input"
            placeholder="Type into the page"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && typed) send("type", typed);
            }}
          />
          <button className="ghost small" disabled={!typed || Boolean(busy)} onClick={() => send("type", typed)}>
            Type
          </button>
        </div>

        <div className="shot-tools">
          <button className="primary small" disabled={Boolean(busy) || !page} onClick={check}>
            {busy === "check" ? <span className="spinner light" /> : null}
            Check
          </button>
          <button className="ghost small" disabled={Boolean(busy) || !page} onClick={auto}>
            {busy === "auto" ? <span className="spinner" /> : null}
            Solve it for me
          </button>
          <button
            className="ghost small"
            aria-label="Refresh the screenshot"
            disabled={Boolean(busy) || !page}
            onClick={() => {
              setFresh(true);
              setTick((t) => t + 1);
            }}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            Refresh
          </button>
        </div>

        {note ? <p className="fineprint">{note}</p> : null}
        {busy === "open" ? <p className="fineprint">Starting the browser…</p> : null}
      </div>
    </div>
  );
}
