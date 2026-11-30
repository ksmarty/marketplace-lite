import { searchUrl, getDoc } from "./server/fb.mjs";
import { extractListings } from "./server/parse.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const html = await getDoc(searchUrl("toronto", "", ""), cookie);
const objs = extractListings(html);
const item = await getDoc(`https://www.facebook.com/marketplace/item/${objs[0].id}/`, cookie);
console.log("title", objs[0].marketplace_listing_title, objs[0].id);
for (const m of item.matchAll(/43\.640441894531/g)) {
  const at = m.index;
  console.log("---context---");
  console.log(item.slice(Math.max(0, at - 700), at + 300).replace(/\\"/g, '"'));
}
