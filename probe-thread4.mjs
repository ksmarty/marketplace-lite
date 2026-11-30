import { getDoc } from "./server/fb.mjs";
import { threadExists } from "./server/messenger.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const ids = ["3064868887188244", "29834948689439130"];
for (const id of ids) {
  const html = await getDoc(`https://www.facebook.com/marketplace/item/${id}/`, cookie);
  const t = html.match(/"all_message_threads":\s*\{[^}]*\}/);
  const title = html.match(/"marketplace_listing_title":"([^"]+)"/);
  const seller = html.match(/"seller":\{"__typename":"[^"]*","id":"(\d+)"/) || html.match(/"id":"(\d{10,})"[^}]*"name":"[^"]+"/);
  console.log(id, title?.[1], "|", t?.[0]);
  const started = Date.now();
  const exists = await threadExists({ cookie, listingId: id, sellerId: seller?.[1] ?? null });
  console.log("   threadExists:", exists, `${Date.now() - started}ms`);
}
