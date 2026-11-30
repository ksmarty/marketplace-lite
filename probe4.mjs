import { getDoc } from "./server/fb.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const id = "1957368051895776";
const html = await getDoc(`https://www.facebook.com/marketplace/item/${id}/`, cookie);
console.log("len", html.length);
const seen = new Set();
for (const m of html.matchAll(/.{60}messag.{80}/gi)) {
  const s = m[0].replace(/\s+/g, " ");
  if (/has_|is_|thread|inbox|again/i.test(s)) seen.add(s);
}
let i = 0;
for (const s of seen) { console.log("•", s); if (++i > 18) break; }
console.log("--- inbox probe");
const inbox = await getDoc("https://www.facebook.com/marketplace/you/inbox/", cookie);
console.log("inbox len", inbox.length, "has redirect", /login|checkpoint/.test(inbox.slice(0, 3000)));
console.log("inbox mentions listing ids:", new Set([...inbox.matchAll(/marketplace\/item\/(\d+)/g)].map(m=>m[1])).size);
