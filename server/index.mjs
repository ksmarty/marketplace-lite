import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { submitCode, startLogin, shutdown } from "./auth.mjs";
import { citySuggestions, clearBlock, fetchImage, item, messagedFor, search, sessionInfo } from "./fb.mjs";
import { readThread, sendMessage, threadExists } from "./messenger.mjs";
import { browserState } from "./browser.mjs";
import {
  autoSolve,
  checkChallenge,
  closeChallenge,
  interact,
  openChallenge,
  peek,
  snapshot,
} from "./challenge.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 8787);

app.use(express.json({ limit: "256kb" }));

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cookieOf(req) {
  const raw =
    req.get("x-fb-cookie") ||
    (typeof req.query.cookie === "string" ? req.query.cookie : "") ||
    "";
  return normalizeCookie(raw);
}

export function normalizeCookie(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  // JSON forms: [{name, value}] or { c_user: "1", xs: "2" }
  if (raw.startsWith("[") || raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((c) => c && c.name && c.value !== undefined)
          .map((c) => `${c.name}=${c.value}`)
          .join("; ");
      }
      return Object.entries(parsed)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    } catch {
      return "";
    }
  }
  const cleaned = raw.replace(/^cookie:\s*/i, "");
  if (!cleaned.includes("=")) return "";
  return cleaned;
}

function fail(res, err) {
  const status = err?.status && Number.isInteger(err.status) ? err.status : 502;
  res.status(status).json({
    error: err?.message || "request failed",
    code: err?.code ?? null,
    retryAfterMs: Number.isFinite(err?.retryAfterMs) ? err.retryAfterMs : null,
  });
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "marketplace-lite", time: Date.now() });
});

// Cheap and offline: the client uses this to tell a cold browser start (~2 s,
// longer on a small box) apart from an ordinary wait.
app.get("/api/browser", (_req, res) => {
  res.json({ ok: true, ...browserState() });
});

app.post("/api/auth/start", async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    const result = await startLogin(String(email || ""), String(password || ""));
    res.json(result);
  } catch (err) {
    fail(res, err);
  }
});

app.post("/api/auth/code", async (req, res) => {
  try {
    const { id, code } = req.body ?? {};
    const result = await submitCode(String(id || ""), String(code || ""));
    res.json(result);
  } catch (err) {
    fail(res, err);
  }
});

app.post("/api/auth/import", async (req, res) => {
  try {
    const cookie = normalizeCookie(req.body?.cookie);
    if (!cookie.includes("c_user=") || !cookie.includes("xs=")) {
      return res
        .status(400)
        .json({ error: "need at least c_user and xs cookies" });
    }
    const info = await sessionInfo(cookie);
    if (!info.ok) {
      return res.status(401).json({ error: "that session looks signed out" });
    }
    res.json({ ...info, cookie });
  } catch (err) {
    fail(res, err);
  }
});

app.get("/api/session", async (req, res) => {
  try {
    const cookie = cookieOf(req);
    if (!cookie) return res.status(401).json({ error: "not signed in" });
    const info = await sessionInfo(cookie);
    if (!info.ok) return res.status(401).json({ error: "session expired" });
    res.json(info);
  } catch (err) {
    fail(res, err);
  }
});

app.get("/api/search", async (req, res) => {
  try {
    const cookie = cookieOf(req);
    if (!cookie) return res.status(401).json({ error: "not signed in" });
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 120) : "";
    const city = typeof req.query.city === "string" ? req.query.city.slice(0, 80) : "";
    // "auto" keeps Marketplace's own relevance order; the other sorts are
    // passed through and mapped in fb.mjs.
    const sort = typeof req.query.sort === "string" ? req.query.sort.slice(0, 24) : "auto";
    const hideFree = req.query.free === "0";
    const radius = clampInt(req.query.radius, 0, 500, 0);
    const ageDays = clampInt(req.query.age, 0, 3650, 0);
    const page = clampInt(req.query.page, 0, 20, 0);
    const result = await search({
      city,
      query: q,
      sort,
      cookie,
      radius,
      ageDays,
      page,
      hideFree,
    });
    res.json(result);
  } catch (err) {
    fail(res, err);
  }
});

// Place-name autocomplete for the city chip (baked table, no network).
app.get("/api/cities", (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  res.json({ cities: citySuggestions(q, 8) });
});

app.get("/api/thread", async (req, res) => {
  try {
    const cookie = cookieOf(req);
    if (!cookie) return res.status(401).json({ error: "not signed in" });
    const listingId = String(req.query.listingId || "");
    const sellerId = String(req.query.sellerId || "");
    if (!listingId && !sellerId) {
      return res.status(400).json({ error: "need a listing or seller" });
    }
    res.json(await readThread({ cookie, listingId, sellerId }));
  } catch (err) {
    fail(res, err);
  }
});

// Does a thread already exist with this seller? Answered by rendering the
// listing and reading its own message control, so it costs a page visit; the
// answer is cached for half an hour and every listing is only asked once.
const threadChecks = new Map();
const threadChecksInFlight = new Map();
const THREAD_CHECK_MS = 30 * 60 * 1000;

app.get("/api/messaged", async (req, res) => {
  try {
    const cookie = cookieOf(req);
    if (!cookie) return res.status(401).json({ error: "not signed in" });
    const listingId = String(req.query.listingId || "");
    const sellerId = String(req.query.sellerId || "");
    if (!listingId && !sellerId) {
      return res.status(400).json({ error: "need a listing or seller" });
    }
    const key = listingId || sellerId;
    const hit = threadChecks.get(key);
    if (hit && Date.now() - hit.at < THREAD_CHECK_MS) {
      return res.json({ messaged: hit.messaged, cached: true });
    }
    let job = threadChecksInFlight.get(key);
    if (!job) {
      /*
       * The item payload states it outright: `all_message_threads.is_empty` is
       * false exactly when a thread exists, and it arrives with the listing we
       * were going to fetch anyway. Driving the browser to read a button label
       * is only the fallback, for a seller with no listing id to ask about.
       */
      job = (listingId
        ? messagedFor(listingId, cookie)
        : threadExists({ cookie, listingId, sellerId })
      ).finally(() => {
        threadChecksInFlight.delete(key);
      });
      threadChecksInFlight.set(key, job);
    }
    const messaged = await job.catch(() => null);
    if (messaged !== null) threadChecks.set(key, { at: Date.now(), messaged });
    res.json({ messaged });
  } catch (err) {
    fail(res, err);
  }
});

app.get("/api/item/:id", async (req, res) => {
  try {
    const cookie = cookieOf(req);
    if (!cookie) return res.status(401).json({ error: "not signed in" });
    res.json(await item(req.params.id, cookie));
  } catch (err) {
    fail(res, err);
  }
});

// Sends a message to a seller. Only reachable when the user turns on
// "Send from the app" in settings; nothing else in this server writes.
app.post("/api/message", async (req, res) => {
  try {
    const cookie = cookieOf(req);
    if (!cookie) return res.status(401).json({ error: "not signed in" });
    const sellerId = String(req.body?.sellerId || "");
    const listingId = String(req.body?.listingId || "");
    const text = String(req.body?.text || "");
    if (text.length > 2000) {
      return res.status(400).json({ error: "message is too long" });
    }
    res.json(await sendMessage({ cookie, sellerId, listingId, text }));
  } catch (err) {
    fail(res, err);
  }
});

app.get("/api/img", async (req, res) => {
  try {
    const url = typeof req.query.u === "string" ? req.query.u : "";    if (!url) return res.status(400).end();
    const img = await fetchImage(url, cookieOf(req));
    res.setHeader("content-type", img.contentType);
    res.setHeader("cache-control", "private, max-age=86400");
    res.send(img.body);
  } catch (err) {
    res.status(err?.status || 502).end();
  }
});

// ---------------------------------------------------------------------------
// Security check, handled by hand: the container shows the page, the person
// taps on it. See server/challenge.mjs for why this exists.
// ---------------------------------------------------------------------------
app.post("/api/challenge/open", async (req, res) => {
  try {
    const cookie = typeof req.body?.cookie === "string" ? req.body.cookie : cookieOf(req);
    res.json({ ok: true, page: await openChallenge(cookie) });
  } catch (err) {
    fail(res, err);
  }
});

app.get("/api/challenge/:id", async (req, res) => {
  try {
    const page = await peek(req.params.id);
    if (!page) return res.status(404).json({ error: "That check is no longer open." });
    res.json({ ok: true, page });
  } catch (err) {
    fail(res, err);
  }
});

app.get("/api/challenge/:id/shot.png", async (req, res) => {
  const fresh = req.query.fresh === "1";
  const shot = await snapshot(req.params.id, { fresh }).catch(() => null);
  if (!shot) return res.status(404).end();
  res.setHeader("content-type", "image/png");
  res.setHeader("cache-control", "no-store");
  res.send(shot);
});

app.post("/api/challenge/:id/input", async (req, res) => {
  try {
    const page = await interact(req.params.id, req.body ?? {});
    if (!page) return res.status(404).json({ error: "That check is no longer open." });
    res.json({ ok: true, page });
  } catch (err) {
    fail(res, err);
  }
});

app.post("/api/challenge/:id/auto", async (req, res) => {
  try {
    const page = await autoSolve(req.params.id);
    if (!page) return res.status(404).json({ error: "That check is no longer open." });
    res.json({ ok: true, page });
  } catch (err) {
    fail(res, err);
  }
});

app.post("/api/challenge/:id/check", async (req, res) => {
  try {
    const result = await checkChallenge(req.params.id);
    if (!result) return res.status(404).json({ error: "That check is no longer open." });
    res.json({ ok: true, ...result });
  } catch (err) {
    fail(res, err);
  }
});

app.delete("/api/challenge/:id", async (req, res) => {
  try {
    res.json({ ok: true, ...(await closeChallenge(req.params.id)) });
  } catch (err) {
    fail(res, err);
  }
});

// "I dealt with it, stop waiting": drop the pause and let the next search speak
// for itself.
app.post("/api/retry", (_req, res) => {
  clearBlock();
  res.json({ ok: true });
});

const dist = path.join(__dirname, "..", "dist");
if (fs.existsSync(dist)) {
  app.use(
    express.static(dist, {
      index: false,
      maxAge: "1h",
      setHeaders(res, filePath) {
        // The shell and the worker must always be revalidated or iOS keeps an
        // old build pinned in the home screen forever.
        if (/(index\.html|sw\.js|manifest\.webmanifest)$/.test(filePath)) {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    }),
  );
  app.get("*", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(dist, "index.html"));
  });
}

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`api listening on http://127.0.0.1:${PORT}`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    await shutdown();
    server.close(() => process.exit(0));
  });
}
