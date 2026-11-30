import { getDoc, sessionInfo } from "./server/fb.mjs";
import { extractListings, objectWith } from "./server/parse.mjs";
import { readFileSync } from "node:fs";

const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const url = "https://www.facebook.com/marketplace/110941395597405/search?query=";
const html = await getDoc(url, cookie);
const listings = extractListings(html);
console.log("listings", listings.length);
const hits = new Set();
const walk = (o, path = "") => {
  if (!o || typeof o !== "object") return;
  for (const [k, v] of Object.entries(o)) {
    if (/messag|thread|replied|contact|inquir/i.test(k)) hits.add(path + k + " = " + JSON.stringify(v)?.slice(0, 90));
    if (v && typeof v === "object" && path.split(".").length < 4) walk(v, path + k + ".");
  }
};
walk(listings[0]);
console.log("--- message-ish keys on a search listing");
for (const h of hits) console.log(h);

const id = listings[0]?.id;
const itemHtml = await getDoc(`https://www.facebook.com/marketplace/item/${id}/`, cookie);
const obj = objectWith(itemHtml, "__isMarketplaceListingRenderable");
const hits2 = new Set();
const walk2 = (o, path = "") => {
  if (!o || typeof o !== "object") return;
  for (const [k, v] of Object.entries(o)) {
    if (/messag|thread|replied|contact|inquir/i.test(k)) hits2.add(path + k + " = " + JSON.stringify(v)?.slice(0, 120));
    if (v && typeof v === "object" && path.split(".").length < 4) walk2(v, path + k + ".");
  }
};
walk2(obj);
console.log("--- message-ish keys on the item page for", id);
for (const h of hits2) console.log(h);
console.log("--- item html has Message again:", /Message again/.test(itemHtml), "| Send message to:", /Send message to/.test(itemHtml));
