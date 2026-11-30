// Sending a message. Facebook has no supported API for Marketplace messages,
// so this drives the real page in the same headless browser the sign-in flow
// uses: open the listing, press its "Send message to <seller>" button, the
// Messenger composer docks, type, press Enter, then confirm the text is in the
// thread. Only reachable when the user turns on "Send from the app".

import { getBrowser, keepWarm, newContext } from "./browser.mjs";

const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pairs(cookie) {
  return String(cookie || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const at = part.indexOf("=");
      return { name: part.slice(0, at), value: part.slice(at + 1) };
    })
    .filter((c) => c.name && c.value);
}

function cookiesFor(cookie) {
  const list = pairs(cookie);
  if (!list.some((c) => c.name === "c_user") || !list.some((c) => c.name === "xs")) {
    const err = new Error("session is missing c_user or xs");
    err.status = 401;
    throw err;
  }
  return list.map((c) => ({
    name: c.name,
    value: c.value,
    domain: ".facebook.com",
    path: "/",
    secure: true,
    httpOnly: false,
    sameSite: "None",
  }));
}

function itemUrl(id) {
  return `https://www.facebook.com/marketplace/item/${id}/`;
}

/**
 * Opens the listing and presses its own message button so the Messenger dock
 * appears. Returns the composer locator, or null when the dock never opened.
 */
async function openDock(page, { listingId, sellerId, tries = 40 }) {
  const target = /^\d{3,25}$/.test(String(listingId || ""))
    ? itemUrl(listingId)
    : `https://www.facebook.com/messages/t/${sellerId}/`;
  await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45000 });

  // Two labels show up depending on thread state: "Send message to …" for a
  // fresh conversation, "Message again" once one exists. Both have hidden
  // 0x0 twins, so only boxes with real size are clickable.
  const openers = page
    .getByText("Message again", { exact: true })
    .or(page.locator('[aria-label^="Send message to"]'));
  const order = [];
  for (let wait = 0; wait < tries && !order.length; wait += 1) {
    await sleep(500);
    const total = await openers.count().catch(() => 0);
    for (let i = total - 1; i >= 0; i -= 1) {
      const box = await openers.nth(i).boundingBox().catch(() => null);
      if (box && box.width >= 20 && box.height >= 12) order.push(i);
    }
  }
  for (const i of order) {
    const el = openers.nth(i);
    await el.scrollIntoViewIfNeeded().catch(() => {});
    await el.click({ timeout: 8000 }).catch(() => {});
    for (let w = 0; w < 24; w += 1) {
      await sleep(500);
      const boxes = page.locator('div[contenteditable="true"][role="textbox"]');
      const n = await boxes.count().catch(() => 0);
      for (let k = n - 1; k >= 0; k -= 1) {
        const cand = boxes.nth(k);
        if (await cand.isVisible().catch(() => false)) return cand;
      }
    }
  }
  return null;
}

export async function sendMessage({ cookie, sellerId, listingId, text }) {
  const clean = String(text || "").trim();
  if (!clean) {
    const err = new Error("message is empty");
    err.status = 400;
    throw err;
  }
  if (clean.length > 2000) {
    const err = new Error("message is too long");
    err.status = 400;
    throw err;
  }
  if (!/^\d{3,25}$/.test(String(sellerId || ""))) {
    const err = new Error("that listing has no seller to message");
    err.status = 400;
    throw err;
  }

  const b = await getBrowser();
  keepWarm();
  const context = await b.newContext({
    userAgent: DESKTOP_UA,
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
  });
  await context.addCookies(cookiesFor(cookie));
  const page = await context.newPage();

  try {
    // The thread URL alone lands on the inbox, so drive it from the listing the
    // way a person would: its own "Send message to …" button opens the composer.
    const composer = await openDock(page, { listingId, sellerId });
    const total = await page
      .getByText("Message again", { exact: true })
      .or(page.locator('[aria-label^="Send message to"]'))
      .count()
      .catch(() => 0);
    if (!composer) {
      const diag = await page
        .evaluate(() => {
          const eds = [...document.querySelectorAll('[contenteditable="true"]')].map((e) => ({
            tag: e.tagName,
            role: e.getAttribute("role"),
            aria: (e.getAttribute("aria-label") || "").slice(0, 40),
            w: Math.round(e.getBoundingClientRect().width),
          }));
          return { eds, body: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 160) };
        })
        .catch(() => ({ eds: [], body: "" }));
      const err = new Error(
        /log in|password/i.test(diag.body) && diag.body.length < 1500
          ? "Facebook asked for a sign-in again — sign in once more in the app."
          : `No message box. openers=${total} editors=${JSON.stringify(
              diag.eds,
            )} page=${diag.body}`,
      );
      err.status = 502;
      throw err;
    }

    await composer.click({ timeout: 5000 }).catch(() => {});
    await page.keyboard.type(clean, { delay: 15 });
    await sleep(300);
    await page.keyboard.press("Enter");

    // Accepted once the composer clears and the text shows up in the thread.
    let verified = false;
    const needle = clean.slice(0, 24);
    for (let i = 0; i < 24 && !verified; i += 1) {
      await sleep(500);
      verified = await page
        .evaluate(
          ([text, mark]) => {
            const box = document.querySelector('div[contenteditable="true"][role="textbox"]');
            const empty = !box || !(box.textContent || "").trim();
            const seen = (document.body.innerText || "").includes(text);
            return seen && (empty || (box && !(box.textContent || "").includes(mark)));
          },
          [needle, needle],
        )
        .catch(() => false);
    }

    return { ok: true, verified, sellerId: String(sellerId) };
  } finally {
    await context.close().catch(() => {});
    await b.close().catch(() => {});
  }
}

const threadCache = new Map(); // listingId -> { at, payload }
const THREAD_TTL = 60 * 1000;

/**
 * Reads the Messenger thread that belongs to a listing, so the app can show
 * the conversation instead of bouncing out to Messenger. Best-effort: the dock
 * only renders history for threads that already exist, and Facebook's DOM is
 * not a contract.
 */
export async function readThread({ cookie, listingId, sellerId }) {
  const key = String(listingId || sellerId || "");
  const hit = threadCache.get(key);
  if (hit && Date.now() - hit.at < THREAD_TTL) return hit.payload;

  const b = await getBrowser();
  keepWarm();
  const context = await b.newContext({
    userAgent: DESKTOP_UA,
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
  });
  await context.addCookies(cookiesFor(cookie));
  const page = await context.newPage();

  try {
    const composer = await openDock(page, { listingId, sellerId, tries: 20 });
    if (!composer) {
      const payload = { ok: false, reason: "no-dock", messages: [] };
      threadCache.set(key, { at: Date.now(), payload });
      return payload;
    }

    // History streams in after the dock opens; wait for the log to settle.
    let snapshot = { title: null, messages: [] };
    for (let i = 0; i < 20; i += 1) {
      await sleep(600);
      snapshot = await page
        .evaluate(() => {
          const log = document.querySelector('[role="log"]');
          if (!log) return { title: null, messages: [] };
          const out = [];
          const seen = new Set();
          const push = (raw) => {
            if (!raw || seen.has(raw)) return;
            const label = raw.replace(/^Enter,\s*/, "").trim();
            const m = label.match(
              /^Message (sent|received) (\d{1,2}:\d{2}\s?[AP]M) by (.+?):\s*([\s\S]*)$/,
            );
            if (!m) return;
            // Messenger renders "You started this chat." as a sent message; it is
            // a status line, not something anyone said.
            if (/^you started this chat\.?$/i.test(m[4].trim())) return;
            seen.add(raw);
            out.push({
              mine: m[1] === "sent",
              time: m[2],
              from: m[3].trim(),
              text: m[4].trim(),
            });
          };
          for (const node of log.querySelectorAll('[aria-label]')) {
            push(node.getAttribute("aria-label"));
          }
          return {
            title: (log.getAttribute("aria-label") || "").replace(
              /^Messages in conversation titled\s*/,
              "",
            ),
            messages: out,
          };
        })
        .catch(() => ({ title: null, messages: [] }));
      if (snapshot.messages.length) break;
    }

    const payload = {
      ok: snapshot.messages.length > 0,
      reason: snapshot.messages.length ? null : "empty-thread",
      title: snapshot.title,
      messages: snapshot.messages,
    };
    threadCache.set(key, { at: Date.now(), payload });
    return payload;
  } finally {
    await context.close().catch(() => {});
    await b.close().catch(() => {});
  }
}

/**
 * Whether a Marketplace thread with the seller already exists.
 *
 * Facebook's server-rendered data has no "messaged" flag anywhere (checked on
 * search payloads, item pages and the marketplace inbox), so the only reliable
 * signal is the label of the listing's own control once it renders: "Message
 * again" means a thread exists, "Send message to <name>" means it does not.
 * That is a page visit per listing, so callers cache the answer.
 *
 * Returns true, false, or null when the page never rendered either label.
 */
export async function threadExists({ cookie, listingId, sellerId }) {
  const context = await newContext(cookie);
  try {
    const page = await context.newPage();
    const target = /^\d{3,25}$/.test(String(listingId || ""))
      ? itemUrl(listingId)
      : `https://www.facebook.com/messages/t/${sellerId}/`;
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45000 });
    const again = page.getByText("Message again", { exact: true });
    const fresh = page.locator('[aria-label^="Send message to"]');
    const sized = async (locator) => {
      const total = await locator.count().catch(() => 0);
      for (let i = total - 1; i >= 0; i -= 1) {
        const box = await locator.nth(i).boundingBox().catch(() => null);
        if (box && box.width >= 20 && box.height >= 12) return true;
      }
      return false;
    };
    for (let wait = 0; wait < 28; wait += 1) {
      await sleep(500);
      if (await sized(again)) return true;
      if (await sized(fresh)) return false;
    }
    return null;
  } finally {
    await context.close().catch(() => {});
  }
}
