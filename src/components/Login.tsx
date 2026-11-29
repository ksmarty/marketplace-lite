import { useState } from "react";
import { api, type Session } from "../api";
import { useBrowserNote } from "../useBrowserNote";

const CREDS_KEY = "ml.creds";
const SALT = "market-lite/creds/v1";

/**
 * "Remember password" keeps the password on this device only. It is scrambled,
 * not encrypted — the key sits in the same bundle, so this protects against a
 * casual look at localStorage, not against someone running script on the origin.
 */
function scramble(text: string) {
  const bytes = new TextEncoder().encode(text);
  const key = new TextEncoder().encode(SALT);
  const out = bytes.map((value, i) => value ^ key[i % key.length]);
  return btoa(String.fromCharCode(...out));
}

function unscramble(text: string) {
  try {
    const key = new TextEncoder().encode(SALT);
    const bytes = Uint8Array.from(atob(text), (ch, i) => ch.charCodeAt(0) ^ key[i % key.length]);
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

function readCreds(): { email: string; password: string } | null {
  try {
    const raw = localStorage.getItem(CREDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { email?: string; pw?: string };
    if (!parsed.pw) return null;
    const password = unscramble(parsed.pw);
    return password ? { email: parsed.email ?? "", password } : null;
  } catch {
    return null;
  }
}

type Props = { onSession: (session: Session) => void };

export default function Login({ onSession }: Props) {
  const [mode, setMode] = useState<"creds" | "cookie">("creds");
  const [saved] = useState(readCreds);
  const [remember, setRemember] = useState(() => Boolean(saved));
  const [email, setEmail] = useState(() => saved?.email || localStorage.getItem("ml.email") || "");
  const [password, setPassword] = useState(() => saved?.password || "");
  const [cookie, setCookie] = useState("");
  const [code, setCode] = useState("");
  const [loginId, setLoginId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const browserNote = useBrowserNote(busy);

  async function submitCreds(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    try {
      localStorage.setItem("ml.email", email.trim());
      if (remember) {
        localStorage.setItem(
          CREDS_KEY,
          JSON.stringify({ email: email.trim(), pw: scramble(password) }),
        );
      } else {
        localStorage.removeItem(CREDS_KEY);
      }
    } catch {
      /* storage is optional */
    }
    setBusy(true);
    try {
      const result = await api.loginStart(email.trim(), password);
      if (result.status === "ok" && result.cookie) {
        onSession({
          cookie: result.cookie,
          name: result.name ?? null,
          userId: result.cookie.match(/c_user=(\d+)/)?.[1] ?? null,
          city: null,
          addedAt: Date.now(),
        });
        return;
      }
      if (result.status === "code") {
        setLoginId(result.id);
        return;
      }
      setError(result.message || "Sign-in failed. Try the cookie option.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!loginId || busy) return;
    setError(null);
    setBusy(true);
    try {
      const result = await api.loginCode(loginId, code);
      if (result.status === "ok" && result.cookie) {
        onSession({
          cookie: result.cookie,
          name: result.name ?? null,
          userId: result.cookie.match(/c_user=(\d+)/)?.[1] ?? null,
          city: null,
          addedAt: Date.now(),
        });
        return;
      }
      setError(result.message || "Code rejected. Try again.");
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitCookie(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const result = await api.loginImport(cookie);
      onSession({
        cookie: result.cookie,
        name: null,
        userId: result.userId,
        city: result.city,
        addedAt: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "That session did not work");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-top">
        <div className="logo">Market</div>
        <p className="muted">Marketplace, read-only.</p>
      </div>

      {loginId ? (
        <form onSubmit={submitCode} className="stack">
          <label className="field">
            <span>Code from your authenticator</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="123456"
              className="code-input"
            />
          </label>
          <button className="primary" disabled={busy || code.length < 5}>
            {busy ? "Checking…" : "Verify"}
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setLoginId(null);
              setCode("");
              setError(null);
            }}
          >
            Back
          </button>
        </form>
      ) : mode === "creds" ? (
        <form onSubmit={submitCreds} className="stack">
          <label className="field">
            <span>Email or phone</span>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="text"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="off"
              autoCorrect="off"
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              autoComplete="current-password"
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span>Remember password</span>
          </label>
          <button className="primary" disabled={busy || !email || !password}>
            {busy ? <span className="spinner light" /> : null}
            {busy ? browserNote || "Signing in…" : "Sign in"}
          </button>
          <button type="button" className="ghost" onClick={() => setMode("cookie")}>
            Use session cookies instead
          </button>
        </form>
      ) : (
        <form onSubmit={submitCookie} className="stack">
          <label className="field">
            <span>Cookie header</span>
            <textarea
              value={cookie}
              onChange={(e) => setCookie(e.target.value)}
              rows={5}
              placeholder="c_user=…; xs=…; datr=…"
              autoCapitalize="off"
              autoCorrect="off"
            />
          </label>
          <button className="primary" disabled={busy || cookie.length < 20}>
            {busy ? "Checking…" : "Connect"}
          </button>
          <button type="button" className="ghost" onClick={() => setMode("creds")}>
            Back to sign in
          </button>
        </form>
      )}

      {error ? <p className="error">{error}</p> : null}
      <p className="fineprint">
        Reads only. Nothing is posted, liked or messaged for you.
        {remember ? " The password stays on this device." : ""}
      </p>
    </div>
  );
}
