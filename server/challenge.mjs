// The security check, handled by a human.
//
// Facebook's "we suspect automated behavior" screen is not something a server
// can talk its way out of: it wants a person to look at it and press a button.
// The app runs headless, so the person cannot see it — which left only "wait
// twenty minutes and hope", and that often does nothing.
//
// So the container lends them its browser. This module keeps one page open on
// the challenge, hands the app a PNG of it, and relays taps and typing back
// into the page. When the page no longer looks like a checkpoint, the cookies
// from that context are handed back to the client so the session stays fresh,
// and the read path is unblocked.
//
// One session at a time is deliberate: this is a single-user app, and a queue
// of challenge browsers would be a memory leak with extra steps.

import { clearBlock } from "./fb.mjs";
import { getBrowser, keepWarm, newContext } from "./browser.mjs";

const WIDTH = 412;
const HEIGHT = 812;
const TTL_MS = 15 * 60 * 1000;
const START_URL = "https://www.facebook.com/marketplace/";
const PROBE_URL =
  "https://www.facebook.com/marketplace/toronto/search?query=sofa&sortBy=creation_time_descend";

// Buttons Facebook's check actually uses. Ordered from the most likely
// harmless one to the last resort; `autoSolve` presses them one at a time and
// stops as soon as the page stops looking like a checkpoint.
const BUTTON_LABELS = [
  "this was me",
  "it was me",
  "continue",
  "ok",
  "okay",
  "confirm",
  "dismiss",
  "next",
  "done",
  "not now",
];

let session = null;

function isCheckpoint(url, html) {
  return (
    String(url || "").includes("/checkpoint/") ||
    /XCheckpointFBScrapingWarningController/.test(html) ||
    /suspicious|automated behavior|security check/i.test(html)
  );
}

async function describe() {
  if (!session) return null;
  const { page } = session;
  const info = await page
    .evaluate(() => {
      const text = (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
      const buttons = [...document.querySelectorAll('[role="button"], button, a[href]')]
        .map((el) => (el.innerText || el.getAttribute("aria-label") || "").trim())
        .filter((label) => label && label.length < 40)
        .slice(0, 24);
      return { title: document.title, text: text.slice(0, 2500), buttons };
    })
    .catch(() => ({ title: "", text: "", buttons: [] }));
  const html = await page.content().catch(() => "");
  return {
    id: session.id,
    url: page.url(),
    width: WIDTH,
    height: HEIGHT,
    checkpoint: isCheckpoint(page.url(), html),
    ...info,
  };
}

function expire() {
  if (!session) return;
  const { id, context } = session;
  session = null;
  context.close().catch(() => {});
  return id;
}

export async function openChallenge(cookie) {
  if (session) await expire();
  const context = await newContext(cookie, {
    width: WIDTH,
    height: HEIGHT,
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();
  const id = Math.random().toString(36).slice(2, 10);
  session = { id, context, page, openedAt: Date.now() };
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
  await page.goto(START_URL, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(600);
  const timer = setTimeout(() => expire(), TTL_MS);
  if (typeof timer.unref === "function") timer.unref();
  return describe();
}

export function sessionFor(id) {
  if (!session || session.id !== id) return null;
  keepWarm();
  return session;
}

/** Current page state, for a client that just wants to look at it again. */
export async function peek(id) {
  if (!sessionFor(id)) return null;
  return describe();
}

export async function snapshot(id, { fresh = false } = {}) {
  const s = sessionFor(id);
  if (!s) return null;
  if (fresh) {
    // The checkpoint renders its form after the first paint, so a plain
    // screenshot can catch the skeleton instead of the buttons. Ask again a
    // little later and wait for the network to go quiet first.
    const { page } = s;
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1200);
  }
  return s.page.screenshot({ type: "png" });
}

/** Relay a tap or keystrokes from the app into the page. */
export async function interact(id, { kind, x, y, text }) {
  const s = sessionFor(id);
  if (!s) return null;
  const { page } = s;
  if (kind === "click") {
    const px = Math.max(0, Math.min(WIDTH - 1, Math.round(Number(x) || 0)));
    const py = Math.max(0, Math.min(HEIGHT - 1, Math.round(Number(y) || 0)));
    await page.mouse.click(px, py);
  } else if (kind === "type") {
    await page.keyboard.type(String(text || ""), { delay: 25 });
  } else if (kind === "key") {
    await page.keyboard.press(String(text || "Enter"));
  } else if (kind === "scroll") {
    await page.mouse.wheel(0, Number(y) || 400);
  }
  await page.waitForTimeout(700);
  return describe();
}

/**
 * Press the buttons a checklist page asks for, one at a time, and stop the
 * moment the page no longer looks like a checkpoint. Returns what it pressed so
 * the app can show it instead of pretending something magic happened.
 */
export async function autoSolve(id) {
  const s = sessionFor(id);
  if (!s) return null;
  const { page } = s;
  const pressed = [];
  for (let round = 0; round < 4; round += 1) {
    const state = await describe();
    if (!state?.checkpoint) break;
    const target = BUTTON_LABELS.find((label) =>
      state.buttons.some((button) => button.toLowerCase().trim() === label),
    );
    if (!target) break;
    const clicked = await page
      .evaluate((label) => {
        const nodes = [...document.querySelectorAll('[role="button"], button, a[href]')];
        const hit = nodes.find(
          (el) => (el.innerText || el.getAttribute("aria-label") || "").trim().toLowerCase() === label,
        );
        if (!hit) return false;
        hit.click();
        return true;
      }, target)
      .catch(() => false);
    if (!clicked) break;
    pressed.push(target);
    await page.waitForTimeout(1500);
    const url = page.url();
    if (url.includes("/checkpoint/")) await page.waitForTimeout(800);
  }
  const state = await describe();
  return state ? { ...state, pressed } : null;
}

/** Cookie header for the context, so a refreshed session can be stored. */
async function cookieHeader() {
  if (!session) return "";
  const cookies = await session.context.cookies().catch(() => []);
  return cookies
    .filter((c) => String(c.domain || "").includes("facebook"))
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
}

/**
 * Does the account still get a checkpoint? Asked from inside this same browser
 * context, so any cookie the challenge just set is already in play. When the
 * answer is no, the read path's cooldown is cleared and the fresh cookie header
 * is returned for the client to store.
 */
export async function checkChallenge(id) {
  const s = sessionFor(id);
  if (!s) return null;
  const { page } = s;
  await page.goto(PROBE_URL, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(800);
  const html = await page.content().catch(() => "");
  const checkpoint = isCheckpoint(page.url(), html);
  const listings = (html.match(/__isMarketplaceListingRenderable/g) || []).length;
  const cleared = !checkpoint && listings > 0;
  if (cleared) {
    clearBlock();
    await page.goto(START_URL, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
  const state = await describe();
  return {
    cleared,
    checkpoint,
    listings,
    cookie: cleared ? await cookieHeader() : "",
    page: state,
  };
}

export async function closeChallenge(id) {
  if (!session || session.id !== id) return { closed: false };
  await expire();
  return { closed: true };
}

export function challengeState() {
  if (!session) return { open: false };
  return { open: true, id: session.id, openedAt: session.openedAt };
}

export async function shutdownChallenge() {
  await expire();
}

export { getBrowser };
