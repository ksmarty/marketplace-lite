// Sign-in helper: drives Facebook's own login page in a headless browser so the
// user can sign in with email + password + 2FA exactly like the real site, and
// we hand back the resulting session cookies. No credentials are stored.

import chromiumPkg from "playwright-core";

const { chromium } = chromiumPkg;

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

export const COOKIE_NAMES = [
  "datr",
  "sb",
  "m_pixel_ratio",
  "wd",
  "c_user",
  "xs",
  "fr",
  "locale",
  "pas",
  "wl_cbv",
  "fbl_st",
  "vpd",
];

const states = new Map(); // id -> { browser, context, page, timer }

function chromiumPath() {
  return (
    process.env.CHROMIUM_PATH ||
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    "/usr/bin/chromium"
  );
}

let browserPromise = null;
export async function browser() {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        executablePath: chromiumPath(),
        args: [
          "--no-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--disable-blink-features=AutomationControlled",
        ],
      })
      .catch((err) => {
        browserPromise = null;
        const raw = String(err?.message || err);
        // The most common container failure is a HOME directory that does not
        // exist (or /dev/shm being too small), which chromium reports as a bare
        // "browser has been closed". Say what is actually wrong.
        const friendly = /Target page, context or browser has been closed|browserType\.launch|ENOENT|EACCES/.test(
          raw,
        )
          ? "The headless browser could not start on this server (this is a container problem, not your password). Use “Use session cookies instead” to sign in, or run the container with HOME set to a writable directory."
          : raw;
        const wrapped = new Error(friendly);
        wrapped.status = 503;
        wrapped.cause = raw;
        throw wrapped;
      });
  }
  return browserPromise;
}

function stateId() {
  return (
    Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 8)
  );
}

async function cookieString(context) {
  const cookies = await context.cookies("https://www.facebook.com");
  const map = new Map();
  for (const c of cookies) {
    if (c.domain.includes("facebook.com")) map.set(c.name, c.value);
  }
  const parts = [];
  for (const name of COOKIE_NAMES) {
    const v = map.get(name);
    if (v !== undefined) parts.push(`${name}=${v}`);
  }
  // Include anything else facebook set that we did not list explicitly.
  for (const [name, v] of map) {
    if (!COOKIE_NAMES.includes(name)) parts.push(`${name}=${v}`);
  }
  return parts.join("; ");
}

async function pageText(page) {
  try {
    return (await page.evaluate(() => document.body?.innerText ?? "")).toLowerCase();
  } catch {
    return "";
  }
}

async function isLoggedIn(page) {
  try {
    const cookies = await page.context().cookies("https://www.facebook.com");
    const hasC = cookies.some((c) => c.name === "c_user" && c.value);
    const hasXs = cookies.some((c) => c.name === "xs" && c.value);
    return hasC && hasXs;
  } catch {
    return false;
  }
}

async function needsCode(page) {
  const text = await pageText(page);
  const url = page.url();
  return (
    /6-digit|six-digit|two-factor|authentication app|enter the code|security code/.test(
      text,
    ) || /two_step|checkpoint|two-factor/i.test(url)
  );
}

async function dismissDialogs(page) {
  for (const label of ["Not now", "Not Now", "Cancel"]) {
    const btn = page.getByText(label, { exact: true }).first();
    try {
      if (await btn.isVisible({ timeout: 600 })) {
        await btn.click({ timeout: 1500 });
        await page.waitForTimeout(400);
      }
    } catch {
      /* not present */
    }
  }
}

async function captureName(page) {
  try {
    await page.goto("https://m.facebook.com/profile.php", {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    });
    const title = await page.title();
    const name = title.replace(/^\(\d+\+?\)\s*/, "").trim();
    if (name && name.toLowerCase() !== "facebook" && name.length < 60) return name;
  } catch {
    /* ignore */
  }
  return null;
}

function remember(id, ctx) {
  const timer = setTimeout(() => {
    const s = states.get(id);
    if (s) s.browser.close().catch(() => {});
    states.delete(id);
  }, 6 * 60 * 1000);
  states.set(id, { ...ctx, timer });
}

async function finish(id, page) {
  const state = states.get(id);
  if (!state) throw new Error("sign-in session expired, start again");
  await dismissDialogs(page);
  const cookie = await cookieString(page.context());
  const name = await captureName(page);
  clearTimeout(state.timer);
  states.delete(id);
  state.browser.close().catch(() => {});
  return { status: "ok", cookie, name };
}

export async function startLogin(email, password) {
  if (!email || !password) throw new Error("email and password required");
  const id = stateId();
  const instance = await browser();
  const context = await instance.newContext({
    userAgent: IPHONE_UA,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    locale: "en-US",
  });
  const page = await context.newPage();
  remember(id, { browser: context, page });

  await page.goto("https://m.facebook.com/login/", {
    waitUntil: "domcontentloaded",
    timeout: 45000,
  });

  const emailInput = page.locator("#m_login_email").first();
  const passInput = page.locator("#m_login_password").first();
  await emailInput.waitFor({ state: "visible", timeout: 20000 });
  await emailInput.click();
  await emailInput.type(email, { delay: 12 });
  await passInput.click();
  await passInput.type(password, { delay: 12 });
  await page.getByText("Log in", { exact: true }).first().click();

  // The weblite login hops between a few screens (2FA, save-device, checkpoint),
  // so wait until the state is unambiguous instead of a fixed delay.
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    if (await isLoggedIn(page)) break;
    if (await needsCode(page)) break;
  }

  if (await isLoggedIn(page)) {
    const done = await finish(id, page);
    return { id, ...done };
  }

  if (await needsCode(page)) {
    return { id, status: "code" };
  }

  const text = await pageText(page);
  if (/captcha|confirm your identity|unusual activity/.test(text)) {
    return {
      id,
      status: "blocked",
      message:
        "Facebook wants extra verification for this login. Open facebook.com once in Safari, then paste your cookies below.",
    };
  }
  const errMatch = text.match(/(password[^\n]{0,80}|wrong[^\n]{0,80}|checkpoint[^\n]{0,40})/);
  const snippet = text.replace(/\s+/g, " ").slice(0, 160);
  return {
    id,
    status: errMatch ? "error" : "unknown",
    message: errMatch ? errMatch[1] : `Sign-in stalled. Facebook said: ${snippet}`,
  };
}

export async function submitCode(id, code) {
  const state = states.get(id);
  if (!state) throw new Error("sign-in session expired, start again");
  const { page } = state;
  const cleaned = String(code || "").replace(/\D/g, "");
  if (cleaned.length < 5) throw new Error("code looks too short");

  const input = page
    .locator(
      'input[type="text"]:visible, input[inputmode="numeric"]:visible, input[name="approvals_code"]:visible',
    )
    .first();
  await input.waitFor({ state: "visible", timeout: 15000 });
  await input.click();
  await input.type(cleaned, { delay: 40 });
  await page.waitForTimeout(300);

  const cont = page.getByText("Continue", { exact: true }).first();
  if (await cont.isVisible().catch(() => false)) {
    await cont.click();
  } else {
    await page.keyboard.press("Enter");
  }
  await page.waitForTimeout(4000);

  if (await isLoggedIn(page)) {
    const done = await finish(id, page);
    return { id, ...done };
  }
  if (await needsCode(page)) {
    return { id, status: "code", message: "That code did not go through." };
  }
  const text = await pageText(page);
  return {
    id,
    status: "error",
    message: /incorrect|wrong|invalid/.test(text)
      ? "That code did not go through."
      : "Verification failed. Try again.",
  };
}

export async function closeState(id) {
  const state = states.get(id);
  if (!state) return;
  clearTimeout(state.timer);
  states.delete(id);
  await state.browser.close().catch(() => {});
}

export async function shutdown() {
  for (const id of [...states.keys()]) await closeState(id);
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b) await b.close().catch(() => {});
    browserPromise = null;
  }
}
