import { getDoc } from "./server/fb.mjs";
import { item } from "./server/fb.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const ids = ["4469931076656470", "1379350357617824", "3064868887188244"];
for (const id of ids) {
  const html = await getDoc(`https://www.facebook.com/marketplace/item/${id}/`, cookie);
  const hits = [...html.matchAll(/"all_message_threads":\s*\{[^}]*\}/g)];
  console.log("==", id, "hits", hits.length);
  for (const h of hits) {
    const before = html.slice(0, h.index);
    const title = before.match(/"marketplace_listing_title":"([^"]+)"/g);
    const itemId = before.match(/"id":"(\d{10,})"/g);
    console.log("   ", h[0], "| nearest title:", title?.slice(-1)[0], "| nearest id:", itemId?.slice(-1)[0]);
  }
  const d = await item(id, cookie);
  console.log("   parsed item:", d.title, "| seller", d.seller?.id ?? d.sellerId, "| coords", d.coords, "| place", d.place);
}
