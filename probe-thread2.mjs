import { getDoc } from "./server/fb.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const ids = ["4469931076656470", "1379350357617824", "3064868887188244", "29834948689439130"];
for (const id of ids) {
  const html = await getDoc(`https://www.facebook.com/marketplace/item/${id}/`, cookie);
  const at = html.indexOf(`"id":"${id}"`);
  const win = at < 0 ? "" : html.slice(Math.max(0, at - 3000), at + 3000);
  const t = win.match(/"all_message_threads":\s*\{[^}]*\}/);
  const loc = win.match(/"item_location":\s*\{\s*"latitude":\s*([-\d.]+),\s*"longitude":\s*([-\d.]+)/);
  const title = win.match(/"marketplace_listing_title":"([^"]+)"/);
  console.log(id, "| found@", at, "|", title?.[1] ?? "(no title in window)");
  console.log("   threads:", t?.[0] ?? "none", "| item_location:", loc ? `${loc[1]},${loc[2]}` : "none");
}
