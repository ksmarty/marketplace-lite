import { search } from "./server/fb.mjs";
import { readFileSync } from "node:fs";
const cookie = readFileSync("/tmp/fbtest/ck4.txt", "utf8").trim();
const res = await search({ city: "Toronto", query: "", cookie });
console.log("count", res.listings?.length, "city", res.area?.city, res.error || "");
const l = res.listings?.[0];
console.log(Object.keys(l || {}));
console.log(JSON.stringify(l).slice(0, 600));
