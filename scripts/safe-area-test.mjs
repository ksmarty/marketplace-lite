#!/usr/bin/env node
/**
 * Layout test for the iPhone safe area.
 *
 * A desktop browser reports `env(safe-area-inset-top)` as 0, so a bar that sits
 * under the dynamic island looks perfectly fine in every casual check and only
 * fails on the phone. This test fakes a 59 px island and a 34 px home indicator
 * by overriding the two custom properties the stylesheet reads, then proves the
 * controls are not only drawn below the island but actually hit-testable there.
 *
 *   npm run build && npm run test:layout
 *
 * It serves `dist/` itself with a stubbed API, so it needs no cookie, no
 * network and no running server. Set CHROME_PATH to point at a Chromium build.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(ROOT, "dist");

/** What an iPhone 15 Pro reports as its insets. */
const SAFE_TOP = 59;
const SAFE_BOTTOM = 34;
const WIDTH = 390;
const HEIGHT = 844;

const LISTING = {
  id: "1001",
  title: "Teal gym shorts",
  price: "CA$20",
  createdTime: Date.now() - 3 * 24 * 3600 * 1000,
  image: null,
  city: "Toronto",
  state: "ON",
  area: "Toronto",
  place: "Toronto, ON",
  sellerId: "555",
  sellerName: "Sara Evans",
  sold: false,
  pending: false,
  live: true,
  km: 0,
};

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function api(path) {
  if (path.startsWith("/api/search")) {
    return {
      area: { requested: "Toronto", slug: "toronto", city: "Toronto", matched: true, coords: { lat: 43.648, lon: -79.3872 }, radius: null },
      // Enough cards that the feed actually scrolls — the scroll-then-open
      // check is meaningless on a page that fits in one screen.
      listings: Array.from({ length: 12 }, (_, index) => ({
        ...LISTING,
        id: `${1000 + index}`,
        title: index ? `Grey sofa ${index}` : LISTING.title,
        image: index ? null : LISTING.image,
      })),
      page: 0,
      next: false,
      source: null,
      fetchedAt: Date.now(),
    };
  }
  if (path.startsWith("/api/item/")) {
    // Long enough that the sheet scrolls: the photo-drag check below needs
    // somewhere to scroll to.
    const description = Array.from({ length: 12 }, () => "Barely worn, pick up on the porch any evening.").join(" ");
    return { ...LISTING, description, photos: [null, null, null], delivery: ["Pickup"], seller: { id: "555", name: "Sara Evans" }, rating: null, coords: { lat: 43.6404, lon: -79.3927, source: "listing" }, messaged: false };
  }
  if (path.startsWith("/api/messaged")) return { messaged: false };
  if (path.startsWith("/api/thread")) return { ok: false, reason: "empty-thread", title: null, messages: [] };
  if (path.startsWith("/api/cities")) return [];
  if (path.startsWith("/api/session")) return { cookie: "stub", name: "Test", userId: "1", city: "Toronto", addedAt: Date.now() };
  if (path.startsWith("/api/health")) return { ok: true, service: "marketplace-lite", time: Date.now() };
  return { ok: true };
}

async function serve() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      const body = JSON.stringify(api(url.pathname + url.search));
      res.writeHead(200, { "content-type": TYPES[".json"], "cache-control": "no-store" });
      return res.end(body);
    }
    if (url.pathname.startsWith("/api/img")) {
      res.writeHead(200, { "content-type": TYPES[".png"] });
      return res.end(PNG);
    }
    const rel = normalize(url.pathname).replace(/^(\.\.[/\\])+/, "").replace(/^[/\\]+/, "");
    const file = join(DIST, rel || "index.html");
    try {
      const data = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
      res.end(data);
    } catch {
      const shell = await readFile(join(DIST, "index.html"));
      res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" });
      res.end(shell);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, url: `http://127.0.0.1:${port}/` };
}

function browserPath() {
  const candidates = [process.env.CHROME_PATH, "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/opt/pw/chromium_headless_shell-1109/chrome-linux/headless_shell"];
  try {
    candidates.push(chromium.executablePath());
  } catch {
    // No bundled build; the list above is all we have.
  }
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) throw new Error("No Chromium found. Set CHROME_PATH.");
  return found;
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const page_helpers = {
  /** The sheet slides in over 220 ms; measure once every animation has finished. */
  async settle(page) {
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
    );
    await page.waitForTimeout(40);
  },
  async rect(page, selector) {
    return page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    }, selector);
  },
  /** True when a tap at the centre of the element reaches that element. */
  async hits(page, selector) {
    return page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { hit: false, reason: "missing" };
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const found = document.elementFromPoint(x, y);
      const reachable = Boolean(found && (found === el || el.contains(found)));
      return { hit: reachable, reason: reachable ? null : `${found?.className || found?.tagName || "nothing"} covers it`, x, y };
    }, selector);
  },
};

async function main() {
  if (!existsSync(join(DIST, "index.html"))) {
    console.error("dist/ is missing — run `npm run build` first.");
    process.exit(2);
  }

  const { server, url } = await serve();
  const browser = await chromium.launch({ executablePath: browserPath(), args: ["--no-sandbox"] });
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  });
  await context.addInitScript(
    ([top, bottom]) => {
      try {
        localStorage.setItem(
          "ml.session",
          JSON.stringify({ cookie: "stub", name: "Test", userId: "1", city: "Toronto", addedAt: Date.now() }),
        );
        localStorage.setItem("ml.prefs", JSON.stringify({ city: "Toronto", radius: 0, ageDays: 0, sendMode: "app" }));
        // Last card only, so the sheet checks still open a card with no thread.
        localStorage.setItem("ml.messaged", JSON.stringify({ "1011": { at: Date.now(), sellerId: "9" } }));
      } catch {
        // A cross-origin frame gets its own script run and no storage.
      }
      const paint = () => {
        const root = document.documentElement;
        root.style.setProperty("--safe-top", `${top}px`);
        root.style.setProperty("--safe-bottom", `${bottom}px`);
      };
      if (document.documentElement) paint();
      document.addEventListener("DOMContentLoaded", paint);
    },
    [SAFE_TOP, SAFE_BOTTOM],
  );

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".card", { timeout: 20000 });

  const inset = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--safe-top").trim());
  check("test insets took effect", inset === `${SAFE_TOP}px`, `--safe-top is ${inset}`);

  // Search page: the top bar clears the island.
  const you = await page_helpers.rect(page, "button.icon[aria-label='You']");
  check("search bar clears the island", Boolean(you && you.top >= SAFE_TOP), you ? `top ${you.top}` : "button missing");
  const youHit = await page_helpers.hits(page, "button.icon[aria-label='You']");
  check("search bar is tappable", youHit.hit, youHit.reason ?? "");

  // Listing sheet.
  await page.locator(".card .thumb").first().click();
  await page.waitForSelector(".sheet-bar", { timeout: 10000 });
  await page.waitForSelector(".gallery", { timeout: 10000 });
  await page_helpers.settle(page);

  const gallery = await page_helpers.rect(page, ".gallery");
  check("listing photo starts below the island", Boolean(gallery && gallery.top >= SAFE_TOP), gallery ? `top ${gallery.top}` : "gallery missing");

  for (const [name, selector] of [
    ["close button", ".sheet-bar button.close"],
    ["pin button", ".sheet-bar .icon-btn[aria-label='Pin listing']"],
    ["share button", ".sheet-bar .icon-btn[aria-label='Share listing']"],
  ]) {
    const rect = await page_helpers.rect(page, selector);
    const inside = Boolean(rect && rect.top >= SAFE_TOP && rect.bottom <= HEIGHT && rect.width >= 32 && rect.height >= 32);
    check(`${name} sits below the island`, inside, rect ? `top ${rect.top}, height ${rect.height}` : "missing");
    const hit = await page_helpers.hits(page, selector);
    check(`${name} is tappable`, hit.hit, hit.reason ?? "");
  }

  // The action bar owns the home indicator instead of adding to it.
  const bar = await page.evaluate(() => {
    const rect = (el) => (el ? el.getBoundingClientRect() : null);
    const actions = document.querySelector(".sheet-actions");
    const button = actions?.querySelector("button");
    const sheet = document.querySelector(".sheet");
    const app = document.querySelector(".app");
    return {
      viewport: innerHeight,
      sheet: rect(sheet)?.bottom ?? null,
      app: rect(app)?.bottom ?? null,
      actions: rect(actions)?.bottom ?? null,
      padding: actions ? getComputedStyle(actions).paddingBottom : null,
      button: rect(button)?.bottom ?? null,
    };
  });
  check(
    "action bar ends at the screen edge",
    bar.actions !== null && Math.abs(bar.actions - bar.viewport) <= 1,
    `actions bottom ${bar.actions}, viewport ${bar.viewport}, sheet ${bar.sheet}, app ${bar.app}`,
  );
  check(
    "action bar pads by the home indicator, not more",
    bar.padding === `${SAFE_BOTTOM}px` && Boolean(bar.button) && bar.button <= bar.viewport - SAFE_BOTTOM + 1,
    `padding ${bar.padding}, button bottom ${bar.button}, limit ${bar.viewport - SAFE_BOTTOM}`,
  );

  // The bar is glued to the bottom edge of the sheet, and the sheet is the
  // measured screen box — so shrinking the sheet has to move the bar with it.
  // The old failure was the opposite: a fixed bar measured against a viewport
  // shorter than the screen, hovering over a band of empty space.
  const shortSheet = await page.evaluate(() => {
    const sheet = document.querySelector(".sheet");
    sheet.style.height = "60vh";
    const actions = document.querySelector(".sheet-actions").getBoundingClientRect();
    const rect = sheet.getBoundingClientRect();
    const foot = document.querySelector(".sheet-foot");
    const out = {
      sheet: +rect.bottom.toFixed(1),
      bottom: +actions.bottom.toFixed(1),
      position: foot ? getComputedStyle(foot).position : null,
    };
    sheet.style.height = "";
    return out;
  });
  check(
    "action bar stays glued to the bottom of the box",
    shortSheet.position === "absolute" && Math.abs(shortSheet.bottom - shortSheet.sheet) <= 1,
    `actions bottom ${shortSheet.bottom}, sheet ${shortSheet.sheet}, foot ${shortSheet.position}`,
  );

  // The body must not be frozen to stop the list scrolling: iOS measures fixed
  // overlays against a `position: fixed` body and lifts them off the bottom.
  // The body is pinned to the viewport so iOS cannot bounce the app, but it
  // must never be shifted by a scroll offset — an offset body is what made a
  // fixed overlay measure from the wrong edge and float the action bar.
  const bodyLock = await page.evaluate(() => {
    const box = document.body.getBoundingClientRect();
    const app = document.querySelector(".app").getBoundingClientRect();
    return {
      position: getComputedStyle(document.body).position,
      top: document.body.style.top,
      offset: Math.round(box.top),
      appTop: Math.round(app.top),
      appBottom: Math.round(app.bottom),
      viewport: innerHeight,
    };
  });
  check(
    "the page behind the sheet keeps the same viewport",
    bodyLock.position === "fixed" && bodyLock.top === "" && bodyLock.offset === 0
      && bodyLock.appTop === 0 && Math.abs(bodyLock.appBottom - bodyLock.viewport) <= 1,
    `position ${bodyLock.position}, top ${JSON.stringify(bodyLock.top)}, body ${bodyLock.offset}, `
      + `app ${bodyLock.appTop}..${bodyLock.appBottom} of ${bodyLock.viewport}`,
  );

  // The message dialog is anchored to the bottom too, so its own inset has to
  // hold: a dialog that pads with a sum rather than max() floats above the home
  // indicator.
  await page.locator(".sheet-actions .primary").click({ timeout: 4000 });
  await page.waitForSelector(".dialog", { timeout: 5000 });
  await page_helpers.settle(page);
  const dialog = await page.evaluate(() => {
    const back = document.querySelector(".dialog-backdrop");
    const box = document.querySelector(".dialog");
    const send = [...document.querySelectorAll(".dialog-actions > *")].find((el) => el.textContent.trim() === "Send");
    return {
      pad: back ? Math.round(Number.parseFloat(getComputedStyle(back).paddingBottom)) : null,
      bottom: box ? Math.round(box.getBoundingClientRect().bottom) : null,
      sendOk: send ? send.getBoundingClientRect().bottom <= innerHeight - 34 + 1 : false,
      viewport: innerHeight,
    };
  });
  check(
    "message dialog clears the home indicator",
    dialog.pad === 34 && dialog.bottom === dialog.viewport - 34 && dialog.sendOk,
    `padding ${dialog.pad}, dialog bottom ${dialog.bottom} of ${dialog.viewport}`,
  );
  await page.locator(".dialog-actions .ghost", { hasText: "Cancel" }).click({ timeout: 4000 });
  await page.waitForSelector(".dialog", { state: "detached", timeout: 5000 });

  // A downward flick on an unzoomed photo leaves the viewer.
  await page.locator(".gallery .gallery-img").first().click({ timeout: 4000 });
  await page.waitForSelector(".viewer", { timeout: 6000 });
  await page_helpers.settle(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i })),
    });
  await touch("touchStart", [{ x: 195, y: 300 }]);
  for (const y of [340, 390, 450, 510]) {
    await touch("touchMove", [{ x: 195, y }]);
    await page.waitForTimeout(40);
  }
  await touch("touchEnd", []);
  await page.waitForTimeout(600);
  const pulled = await page.locator(".viewer").count();
  check("swiping down leaves the photo viewer", pulled === 0, pulled ? "viewer still open" : "");

  // A shop listing can be scrolled by dragging on its photo. touch-action: pan-x
  // used to swallow the gesture, so the photo was a dead zone for scrolling.
  const room = await page.evaluate(() => {
    const sc = document.querySelector(".sheet-scroll");
    return { room: sc.scrollHeight - sc.clientHeight, top: sc.scrollTop, touch: getComputedStyle(document.querySelector(".gallery-track")).touchAction };
  });
  const trackBox = await page.locator(".gallery-track").boundingBox();
  if (trackBox && room.room > 80) {
    const x = Math.round(trackBox.x + trackBox.width / 2);
    const y = Math.round(trackBox.y + trackBox.height * 0.72);
    await touch("touchStart", [{ x, y }]);
    for (const dy of [30, 70, 120, 170]) {
      await touch("touchMove", [{ x, y: y - dy }]);
      await page.waitForTimeout(40);
    }
    await touch("touchEnd", []);
    await page.waitForTimeout(450);
    const moved = await page.evaluate(() => ({
      top: document.querySelector(".sheet-scroll").scrollTop,
      left: Math.round(document.querySelector(".gallery-track").scrollLeft),
    }));
    check(
      "a vertical drag on a photo scrolls the listing",
      moved.top > 40 && moved.left === 0,
      `scrollTop ${moved.top}, track left ${moved.left}, touch-action ${room.touch}`,
    );
    await page.evaluate(() => {
      document.querySelector(".sheet-scroll").scrollTop = 0;
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
  } else {
    check("a vertical drag on a photo scrolls the listing", false, `sheet has nothing to scroll (room ${room.room})`);
  }

  // A real click proves the hit test, not just the geometry.
  await page.locator(".sheet-bar .icon-btn[aria-label='Pin listing']").click({ timeout: 4000 });
  const pinned = await page.locator(".sheet-bar button[aria-label='Unpin listing']").count();
  check("pin button actually receives the tap", pinned === 1, pinned ? "" : "label never flipped to Unpin");

  // Photo viewer.
  await page.locator(".gallery .gallery-img").first().click();
  await page.waitForSelector(".viewer", { timeout: 5000 });
  await page_helpers.settle(page);
  const viewerClose = await page_helpers.rect(page, ".viewer-close");
  check("viewer close clears the island", Boolean(viewerClose && viewerClose.top >= SAFE_TOP), viewerClose ? `top ${viewerClose.top}` : "missing");
  const viewerHit = await page_helpers.hits(page, ".viewer-close");
  check("viewer close is tappable", viewerHit.hit, viewerHit.reason ?? "");
  await page.locator(".viewer-close").click({ timeout: 4000 });
  await page.waitForSelector(".viewer", { state: "detached", timeout: 5000 });
  check("viewer close works", true);

  await page.locator(".sheet-bar button.close").click({ timeout: 4000 });
  await page.waitForSelector(".sheet", { state: "detached", timeout: 5000 });
  check("sheet close works", true);

  // Scrolling the feed before opening a listing used to lift the whole sheet by
  // the scroll offset, so its box ended halfway up the screen with the feed
  // showing underneath. The fix was to stop freezing the body; this check keeps
  // the failure reproducible — tap a card that is already on screen, without
  // letting the test scroll it into view first.
  // The feed scrolls inside the app now, not in the document.
  await page.evaluate(() => {
    document.querySelector(".results").scrollTop = 320;
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const docScroll = await page.evaluate(() => {
    window.scrollTo(0, 400);
    return Math.round(window.scrollY);
  });
  check("the document itself never scrolls", docScroll === 0, `window.scrollY ${docScroll}`);
  const target = await page.evaluate(() => {
    const card = [...document.querySelectorAll(".card")].find((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top > 120 && rect.bottom < innerHeight - 120;
    });
    if (!card) return null;
    const rect = card.getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
      scrollY: Math.round(document.querySelector(".results").scrollTop),
    };
  });
  if (target) {
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector(".sheet", { timeout: 10000 });
    await page_helpers.settle(page);
    const box = await page.evaluate(() => {
      const rect = document.querySelector(".sheet").getBoundingClientRect();
      return {
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        viewport: innerHeight,
        scrollY: Math.round(document.querySelector(".results").scrollTop),
      };
    });
    check(
      "a listing opened after scrolling still fills the screen",
      box.top === 0 && Math.abs(box.bottom - box.viewport) <= 1,
      `scrolled ${box.scrollY}, sheet ${box.top}..${box.bottom} of ${box.viewport}`,
    );

    // Dragging on the footer used to move the sheet, because the document was
    // the scroll container and the bar's drag chained into it.
    const bar = await page.locator(".sheet-actions").boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const drag = async (from, dy) => {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: from.x, y: from.y }],
      });
      for (let i = 1; i <= 6; i += 1) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: from.x, y: from.y + (dy * i) / 6 }],
        });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const from = { x: Math.round(bar.x + bar.width / 2), y: Math.round(bar.y + bar.height / 2) };
    await drag(from, -180);
    await drag(from, 120);
    await page_helpers.settle(page);
    const after = await page.evaluate(() => {
      const rect = document.querySelector(".sheet").getBoundingClientRect();
      const scroller = document.querySelector(".sheet-scroll");
      const foot = document.querySelector(".sheet-foot");
      return {
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        list: scroller ? Math.round(scroller.scrollTop) : -1,
        doc: Math.round(window.scrollY),
        touch: foot ? getComputedStyle(foot).touchAction : null,
      };
    });
    check(
      "the action bar swallows drags",
      after.touch === "none",
      `touch-action ${after.touch}`,
    );
    check(
      "dragging the footer moves nothing",
      after.top === 0 && Math.abs(after.bottom - box.viewport) <= 1 && after.doc === 0 && after.list === 0,
      `sheet ${after.top}..${after.bottom}, list ${after.list}, window ${after.doc}`,
    );
    await page.locator(".sheet-bar button.close").click({ timeout: 4000 });
    await page.waitForSelector(".sheet", { state: "detached", timeout: 5000 });
  } else {
    check("a listing opened after scrolling still fills the screen", false, "no card was on screen to tap");
  }

  // A listing you messaged about was necessarily opened, so the eye has to be
  // there even though nothing ever wrote it to the viewed list.
  const seenRule = await page.evaluate(() => {
    const card = document.querySelector('.card[data-id="1011"]');
    return {
      msg: Boolean(card?.querySelector(".badge.msg")),
      seen: Boolean(card?.querySelector(".badge.seen")),
    };
  });
  check("messaged counts as seen", seenRule.msg && seenRule.seen, `messaged ${seenRule.msg}, viewed ${seenRule.seen}`);

  // One height, three boxes. `--app-height` is measured in index.html because
  // iOS reports a viewport that is not the screen; if the shell follows it but
  // the sheet still resolves against the viewport, the phone's short reading
  // shows up as a band of nothing between the bar and the edge of the screen.
  await page.locator(".card .thumb").first().click();
  await page.waitForSelector(".sheet", { timeout: 10000 });
  await page_helpers.settle(page);
  const follows = await page.evaluate(() => {
    const root = document.documentElement;
    const before = getComputedStyle(root).getPropertyValue("--app-height").trim();
    root.style.setProperty("--app-height", "700px");
    const bottom = (selector) => {
      const el = document.querySelector(selector);
      return el ? Math.round(el.getBoundingClientRect().bottom) : null;
    };
    const out = { app: bottom(".app"), sheet: bottom(".sheet"), foot: bottom(".sheet-foot") };
    if (before) root.style.setProperty("--app-height", before);
    else root.style.removeProperty("--app-height");
    return out;
  });
  check(
    "the shell, the sheet and the bar share one measured height",
    follows.app === 700 && follows.sheet === 700 && follows.foot === 700,
    `app ${follows.app}, sheet ${follows.sheet}, bar ${follows.foot}`,
  );
  await page.locator(".sheet-bar button.close").click({ timeout: 4000 });
  await page.waitForSelector(".sheet", { state: "detached", timeout: 5000 });

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no horizontal overflow", overflow <= 0, `${overflow}px`);
  check("no page errors", errors.length === 0, errors[0] ?? "");

  await browser.close();
  server.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log(failed.map((r) => `  - ${r.name}${r.detail ? ` (${r.detail})` : ""}`).join("\n"));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
