import { getDoc, searchUrl, item } from "./server/fb.mjs";
import { extractListings, objectWith } from "./server/parse.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const html = await getDoc(searchUrl("110941395597405", "", "auto"), cookie);
const listings = extractListings(html);
console.log("listings", listings.length);
const hits = new Set();
const walk = (o, path = "", depth = 0) => {
  if (!o || typeof o !== "object" || depth > 4) return;
  for (const [k, v] of Object.entries(o)) {
    if (/messag|thread|replied|inquir|conversation|chat/i.test(k)) hits.add(path + k + " = " + JSON.stringify(v)?.slice(0, 100));
    if (v && typeof v === "object") walk(v, path + k + ".", depth + 1);
  }
};
walk(listings[0]);
console.log("--- raw keys:", Object.keys(listings[0] || {}).join(","));
for (const h of hits) console.log(h);
const d = await item(listings[0].id, cookie);
console.log("--- detail keys:", Object.keys(d || {}).join(","));
