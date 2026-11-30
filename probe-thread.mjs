import { getDoc } from "./server/fb.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const ids = {
  messaged: "4469931076656470",
  sibling: "1379350357617824",
  fresh: "3064868887188244",
};
for (const [name, id] of Object.entries(ids)) {
  const html = await getDoc(`https://www.facebook.com/marketplace/item/${id}/`, cookie);
  const t = html.match(/"all_message_threads":\s*\{[^}]*\}/);
  const loc = html.match(/"item_location":\s*\{\s*"latitude":\s*([-\d.]+),\s*"longitude":\s*([-\d.]+)\s*\}/);
  const loc2 = html.match(/"location":\s*\{\s*"latitude":\s*([-\d.]+),\s*"longitude":\s*([-\d.]+)\s*\}/);
  const title = html.match(/"marketplace_listing_title":"([^"]+)"/);
  console.log(name, id, "|", title?.[1]);
  console.log("  threads:", t?.[0]);
  console.log("  item_location:", loc ? `${loc[1]},${loc[2]}` : "none", "location:", loc2 ? `${loc2[1]},${loc2[2]}` : "none");
}
