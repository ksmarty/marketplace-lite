import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";

const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
await ctx.addInitScript(
  ([ck]) => {
    try {
      localStorage.setItem("ml.session", JSON.stringify(ck));
      localStorage.setItem(
        "ml.prefs",
        JSON.stringify({ city: "Toronto", sort: "auto", radius: 25, ageDays: 0, hideFree: false, sendMode: "app" }),
      );
    } catch {}
  },
  [{ cookie }],
);
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:4100/preview/8b2895fde845/", { waitUntil: "networkidle" });
await p.waitForTimeout(2400);
const r = (el) => {
  const b = el.getBoundingClientRect();
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};

const out = {};
out.chips = await p.evaluate(() => {
  const box = (el) => {
    const b = el.getBoundingClientRect();
    return { x: Math.round(b.x), w: Math.round(b.width), text: el.textContent };
  };
  const chips = [...document.querySelectorAll(".filters .chip, .filters-scroll .chip")].map(box);
  return chips;
});
out.chipPad = await p.evaluate(() => {
  const c = document.querySelector(".filters-scroll .chip");
  const cs = getComputedStyle(c);
  return { padL: cs.paddingLeft, padR: cs.paddingRight, gap: cs.gap, disp: cs.display, just: cs.justifyContent };
});
out.cityText = await p.evaluate(() => document.querySelector(".card .city")?.textContent);
out.ages = await p.evaluate(() => [...document.querySelectorAll(".card .age")].slice(0, 6).map((e) => e.textContent));

await p.click(".card .thumb");
await p.waitForTimeout(1900);
await p.click(".gallery-img");
await p.waitForTimeout(900);
out.viewer = await p.evaluate(() => {
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
  };
  return {
    win: { w: innerWidth, h: innerHeight, scrollY },
    viewer: box(".viewer"),
    top: box(".viewer-top"),
    stage: box(".viewer-stage"),
    slide: box(".viewer-slide"),
    img: box(".viewer-slide img"),
    dots: box(".viewer-dots"),
    sheetTransform: getComputedStyle(document.querySelector(".sheet")).transform,
    viewerParent: document.querySelector(".viewer")?.parentElement?.className,
  };
});
out.mapSrc = await p.evaluate(() => document.querySelector(".map iframe")?.getAttribute("src") || null);
console.log(JSON.stringify(out, null, 1));
await browser.close();
