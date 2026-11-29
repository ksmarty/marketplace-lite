// Sending a message. Facebook has no supported API for Marketplace messages,
// so this drives the real page in the same headless browser the sign-in flow
// uses: open the listing, press its "Send message to <seller>" button, the
// Messenger composer docks, type, press Enter, then confirm the text is in the
// thread. Only reachable when the user turns on "Send from the app".

import chromiumPkg from "playwright-core";

const { chromium } = chromiumPkg;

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

  // A dedicated browser: a shared instance can sit throttled in the background
  // and then Facebook never hydrates the seller panel we need to click.
  const b = await chromium
    .launch({
      executablePath:
        process.env.CHROMIUM_PATH ||
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
        "/usr/bin/chromium",
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-blink-features=AutomationControlled",
      ],
    })
    .catch((err) => {
      const raw = String(err?.message || err);
      const wrapped = new Error(
        /Target page, context or browser has been closed|browserType\.launch|ENOENT|EACCES/.test(raw)
          ? "The headless browser could not start on this server, so nothing was sent. Check the container's HOME directory is writable, or use the Messenger hand-off instead."
          : raw,
      );
      wrapped.status = 503;
      wrapped.cause = raw;
      throw wrapped;
    });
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
    const target = /^\d{3,25}$/.test(String(listingId || ""))
      ? `https://www.facebook.com/marketplace/item/${listingId}/`
      : `https://www.facebook.com/messages/t/${sellerId}/`;
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45000 });

    // The seller panel with its "Send message to …" button hydrates late, and a
    // click only counts once the docked composer shows up.
    let composer = null;
    // Two labels show up depending on the thread state: "Send message to …"
    // on a fresh conversation, "Message again" once one exists.
    const openers = page
      .getByText("Message again", { exact: true })
      .or(page.locator('[aria-label^="Send message to"]'));
    let total = 0;
    const order = [];
    for (let wait = 0; wait < 40 && !order.length; wait += 1) {
      await sleep(500);
      total = await openers.count().catch(() => 0);
      for (let i = total - 1; i >= 0; i -= 1) {
        const box = await openers.nth(i).boundingBox().catch(() => null);
        if (box && box.width >= 20 && box.height >= 12) order.push(i);
      }
    }
    for (const i of order) {
      const el = openers.nth(i);
      await el.scrollIntoViewIfNeeded().catch(() => {});
      await el.click({ timeout: 8000 }).catch(() => {});
      for (let w = 0; w < 24 && !composer; w += 1) {
        await sleep(500);
        const boxes = page.locator('div[contenteditable="true"][role="textbox"]');
        const n = await boxes.count().catch(() => 0);
        for (let k = n - 1; k >= 0 && !composer; k -= 1) {
          const cand = boxes.nth(k);
          if (await cand.isVisible().catch(() => false)) composer = cand;
        }
      }
      if (composer) break;
    }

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
          : `No message box. openers=${total} clicked=${order.length} editors=${JSON.stringify(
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
