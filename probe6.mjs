import { newContext, closeBrowser } from "./server/browser.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const ctx = await newContext(cookie, { width: 1280, height: 900 });
const page = await ctx.newPage();
await page.goto("https://www.facebook.com/marketplace/you/inbox/", { waitUntil: "domcontentloaded", timeout: 45000 });
await page.waitForTimeout(5000);
for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 900); await page.waitForTimeout(1200); }
const links = await page.evaluate(() => [...document.querySelectorAll('a[href*="/marketplace/item/"], a[href*="/messages/t/"]')]
  .map(a => ({ href: a.getAttribute("href"), text: (a.innerText || "").replace(/\s+/g, " ").slice(0, 60) })));
console.log("links", links.length);
for (const l of links.slice(0, 25)) console.log(JSON.stringify(l));
const body = (await page.evaluate(() => document.body.innerText)).replace(/\n{2,}/g, "\n");
console.log("--- body\n" + body.slice(0, 1200));
await ctx.close();
await closeBrowser();
