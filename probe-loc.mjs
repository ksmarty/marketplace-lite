import { searchUrl, getDoc } from "./server/fb.mjs";
import { objectWith, extractListings } from "./server/parse.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const html = await getDoc(searchUrl({ city: "toronto", query: "", sort: "" }), cookie);
const objs = extractListings(html);
console.log("listings", objs.length);
for (const o of objs.slice(0, 4)) {
  const loc = o.location || {};
  console.log(JSON.stringify({
    title: o.marketplace_listing_title,
    city: loc.reverse_geocode?.city,
    page: loc.reverse_geocode?.city_page,
    geoType: loc.reverse_geocode?.city_page?.name,
    keys: Object.keys(loc),
    raw: loc,
  }, null, 1).slice(0, 1200));
}
const item = await getDoc(`https://www.facebook.com/marketplace/item/${objs[0].id}/`, cookie);
const lats = [...item.matchAll(/"latitude":\s*([-\d.]+),\s*"longitude":\s*([-\d.]+)/g)].map((m) => `${m[1]},${m[2]}`);
console.log("coords in item html", [...new Set(lats)].slice(0, 10));
console.log("has location_text", /"location_text"/.test(item), (item.match(/"location_text":\{[^}]*\}/) || [])[0]);
console.log("reverse_geocode in item", [...new Set([...item.matchAll(/"reverse_geocode":\{[^}]{0,300}?\}/g)].map((m)=>m[0]))].slice(0,3));
