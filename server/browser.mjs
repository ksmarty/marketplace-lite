// One Chromium for the whole process.
//
// Sign-in needs a real browser (Facebook's 2FA page), Messenger needs one to
// open the thread dock, and reading Marketplace pages is more plausible from a
// browser than from fetch(), which has a TLS/HTTP-2 fingerprint of its own.
// Launching a browser per job left two or three idle Chromiums resident after a
// burst of activity; a single instance with throw-away contexts is smaller, and
// keeps the deployment one service, one binary.

import chromiumPkg from "playwright-core";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const { chromium } = chromiumPkg;

export const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";

// How long the browser stays up after the last job before it is shut down. A
// signed-in session costs ~200 MB of RAM, so it should not outlive the work by
// much; the next job simply pays the ~2 s start again.
const IDLE_MS = Math.max(0, Number(process.env.BROWSER_IDLE_MS ?? 5 * 60 * 1000)) || 0;

// Playwright's own build, when the image ships it instead of the distro's
// chromium package. `npx playwright-core install --only-shell chromium` drops
// chromium_headless_shell-<build>/chrome-headless-shell-linux64/chrome-headless-shell
// under PLAYWRIGHT_BROWSERS_PATH; the build number changes with every Playwright
// release, so find it rather than hard-code it.
function bundledShell(root) {
  let builds = [];
  try {
    builds = readdirSync(root).filter((name) => name.startsWith("chromium_headless_shell"));
  } catch {
    return null;
  }
  for (const build of builds) {
    for (const dir of ["chrome-headless-shell-linux64", "chrome-linux"]) {
      for (const bin of ["chrome-headless-shell", "headless_shell"]) {
        const path = join(root, build, dir, bin);
        if (existsSync(path)) return path;
      }
    }
  }
  return null;
}

function chromiumPath() {
  const explicit = process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit) return explicit;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const found = root ? bundledShell(root) : null;
  return found || "/usr/bin/chromium";
}

let browserPromise = null;
let instance = null;
let idleTimer = null;
let jobs = 0;
let idleMs = IDLE_MS;

function launch() {
  return chromium
    .launch({
      executablePath: chromiumPath(),
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-extensions",
        "--disable-background-timer-throttling",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-blink-features=AutomationControlled",
      ],
    })
    .catch((err) => {
      browserPromise = null;
      const raw = String(err?.message || err);
      // The common container failure is a HOME directory that does not exist or
      // a /dev/shm that is too small; chromium reports both as a bare "browser
      // has been closed", which looks like a Playwright bug but is not.
      const wrapped = new Error(
        /Target page, context or browser has been closed|browserType\.launch|ENOENT|EACCES/.test(raw)
          ? "The headless browser could not start on this server (this is a container problem, not your password). Check that HOME is a writable directory and that /dev/shm has room."
          : raw,
      );
      wrapped.status = 503;
      wrapped.cause = raw;
      throw wrapped;
    });
}

export async function getBrowser() {
  if (!browserPromise) {
    browserPromise = launch().then((b) => {
      instance = b;
      keepWarm();
      return b;
    });
  }
  const ready = await browserPromise.catch((err) => {
    browserPromise = null;
    instance = null;
    throw err;
  });
  if (!ready.isConnected()) {
    browserPromise = launch();
    instance = null;
    return getBrowser();
  }
  keepWarm();
  return ready;
}

/** Keeps the browser warm for a few minutes after the last job, then frees the RAM. */
export function keepWarm() {
  if (idleTimer) clearTimeout(idleTimer);
  if (!instance) return;
  if (idleMs <= 0) return; // BROWSER_IDLE_MS=0 keeps it up for the process lifetime
  idleTimer = setTimeout(() => {
    closeBrowser().catch(() => {});
  }, idleMs);
  if (typeof idleTimer.unref === "function") idleTimer.unref();
}

export async function closeBrowser() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const pending = browserPromise;
  browserPromise = null;
  instance = null;
  if (!pending) return;
  const ready = await pending.catch(() => null);
  if (ready) await ready.close().catch(() => {});
}

/** Turns the app's `c_user=…; xs=…` header into Playwright cookies. */
export function cookiesFor(cookie) {
  return String(cookie || "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.includes("="))
    .map((part) => {
      const at = part.indexOf("=");
      return {
        name: part.slice(0, at).trim(),
        value: part.slice(at + 1).trim(),
        domain: ".facebook.com",
        path: "/",
        secure: true,
        httpOnly: false,
        sameSite: "None",
      };
    })
    .filter((c) => c.name && c.value);
}

export async function newContext(cookie, { userAgent = DESKTOP_UA, width = 1280, height = 900 } = {}) {
  const browser = await getBrowser();
  keepWarm();
  const context = await browser.newContext({
    userAgent,
    viewport: { width, height },
    locale: "en-US",
    timezoneId: "America/Toronto",
  });
  if (cookie) await context.addCookies(cookiesFor(cookie));
  jobs += 1;
  return context;
}

/**
 * Loads a URL in the shared browser and returns the serialised DOM. Marketplace
 * is server-rendered, so the JSON payload the parser wants is in the initial
 * HTML; we still wait for the marker so a slow paint is not read as an empty
 * page.
 */
export async function browserDoc(url, { cookie, marker = "__isMarketplaceListingRenderable", settle = 900, timeout = 45000 } = {}) {
  const context = await newContext(cookie);
  try {
    const page = await context.newPage();
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout });
    if (marker) {
      await page
        .waitForFunction((needle) => document.documentElement.outerHTML.includes(needle), marker, {
          timeout: settle,
        })
        .catch(() => {});
    }
    return {
      url: page.url(),
      status: res?.status() ?? null,
      html: await page.evaluate(() => document.documentElement.outerHTML),
    };
  } finally {
    await context.close().catch(() => {});
  }
}

export function browserStats() {
  return { warm: Boolean(instance), starting: Boolean(browserPromise) && !instance, jobs };
}

/**
 * What the UI asks for so it can say "starting the browser" instead of a bare
 * spinner: a cold start is ~2 s here and much longer on a small VPS.
 */
export function browserState() {
  return {
    warm: Boolean(instance),
    starting: Boolean(browserPromise) && !instance,
    idleMs,
    jobs,
  };
}

/** Test/dev hook: change the idle timeout at runtime. */
export function setIdleMs(ms) {
  idleMs = Math.max(0, Number(ms) || 0);
  keepWarm();
  return idleMs;
}
