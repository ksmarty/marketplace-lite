// Read-only Facebook Marketplace client. Every request here is a plain GET
// against facebook.com using the caller's own session cookies.

import {
  cityOf,
  extractListings,
  objectWith,
  toCard,
  toDetail,
} from "./parse.mjs";

const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36";

function headers(cookie, extra = {}) {
  return {
    "user-agent": DESKTOP_UA,
    accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "accept-language": "en-US,en;q=0.9",
    "sec-ch-ua": '"Not:A-Brand";v="8", "Chromium";v="139", "Google Chrome";v="139"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"macOS"',
    "sec-fetch-dest": "document",
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "same-origin",
    "sec-fetch-user": "?1",
    "upgrade-insecure-requests": "1",
    ...(cookie ? { cookie } : {}),
    ...extra,
  };
}

const cache = new Map(); // url -> { at, html }
const CACHE_MS = 3 * 60 * 1000;

export async function getDoc(url, cookie) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.html;
  const res = await fetch(url, { headers: headers(cookie), redirect: "follow" });
  if (!res.ok) {
    const err = new Error(`facebook responded ${res.status}`);
    err.status = res.status === 404 ? 404 : 502;
    throw err;
  }
  const html = await res.text();
  cache.set(url, { at: Date.now(), html });
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return html;
}

export function slugifyCity(input) {
  return String(input || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/['’.]/g, "")
    .replace(/[,\s]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function squash(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// Facebook's slug for a city is not always the city name (New York -> nyc,
// Los Angeles -> la). Aliases are tried only after the literal slug fails.
const CITY_ALIASES = {
  newyork: ["nyc"],
  newyorkcity: ["nyc"],
  losangeles: ["la"],
  sanfrancisco: ["sf"],
  washington: ["dc"],
  washingtondc: ["dc"],
  lasvegas: ["vegas"],
  philadelphia: ["philly"],
  saintlouis: ["st-louis"],
  stlouis: ["saint-louis"],
  saintpaul: ["st-paul"],
  saltlakecity: ["slc"],
  sandiego: ["sd"],
};

export function slugCandidates(input) {
  const raw = String(input || "").trim();
  if (!raw) return [];
  if (/^\d{6,}$/.test(raw)) return [raw];
  const base = slugifyCity(raw);
  const out = new Set([base]);
  out.add(base.replace(/-/g, ""));
  if (base.startsWith("st-")) out.add("saint-" + base.slice(3));
  if (base.startsWith("saint-")) out.add("st-" + base.slice(6));
  if (base.startsWith("mount-")) out.add("mt-" + base.slice(6));
  if (base.startsWith("fort-")) out.add("ft-" + base.slice(5));
  for (const alias of CITY_ALIASES[base.replace(/-/g, "")] ?? []) out.add(alias);
  return [...out].filter(Boolean).slice(0, 4);
}

export function searchUrl(citySlug, query, sort) {
  const slug = encodeURIComponent(citySlug);
  // An empty search page renders no listings at all, so a blank query browses
  // the area feed instead — same as tapping into the city on Facebook.
  if (!query) return sort ? `https://www.facebook.com/marketplace/${slug}/` : `https://www.facebook.com/marketplace/${slug}/`;
  const params = new URLSearchParams();
  params.set("query", query);
  if (sort) params.set("sortBy", sort);
  return `https://www.facebook.com/marketplace/${slug}/search?${params.toString()}`;
}

export async function resolveCity(input, cookie) {
  const raw = String(input || "").trim();
  if (!raw) return { slug: "toronto", city: null, matched: false, requested: "" };
  const cands = slugCandidates(raw);
  let firstFound = null;
  for (const slug of cands) {
    let html;
    try {
      html = await getDoc(searchUrl(slug, "", null), cookie);
    } catch {
      continue;
    }
    const city = cityOf(extractListings(html));
    if (!city) continue;
    if (!firstFound) firstFound = { slug, city, matched: false, requested: raw };
    if (squash(city).includes(squash(raw)) || squash(raw).includes(squash(city))) {
      return { slug, city, matched: true, requested: raw };
    }
  }
  if (firstFound) return firstFound;
  return { slug: cands[0], city: null, matched: false, requested: raw };
}

export async function search({ city, query, sort, cookie }) {
  const raw = String(city || "").trim();
  const cands = raw ? slugCandidates(raw) : ["toronto"];
  let fallback = null;
  for (const slug of cands) {
    const html = await getDoc(searchUrl(slug, query, sort), cookie);
    const objects = extractListings(html);
    const result = {
      area: {
        requested: raw || null,
        slug,
        city: cityOf(objects),
        matched: !raw || squashMatch(cityOf(objects), raw),
      },
      listings: objects.map(toCard),
      fetchedAt: Date.now(),
    };
    if (!fallback) fallback = result;
    if (!result.listings.length) continue;
    if (result.area.matched) return result;
  }
  return fallback ?? { area: { requested: raw || null, slug: cands[0], city: null, matched: false }, listings: [], fetchedAt: Date.now() };
}

function squashMatch(city, requested) {
  const a = squash(city);
  const b = squash(requested);
  if (!a || !b) return false;
  return a.includes(b) || b.includes(a);
}

function mergeObjects(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v) && !v.length) continue;
    out[k] = v;
  }
  return out;
}

export async function item(id, cookie) {
  if (!/^\d{3,25}$/.test(String(id))) {
    const err = new Error("invalid listing id");
    err.status = 400;
    throw err;
  }
  const html = await getDoc(`https://www.facebook.com/marketplace/item/${id}/`, cookie);
  const objects = extractListings(html);
  const sameId = objects.find((o) => String(o.id) === String(id));
  const around = objectWith(html, "redacted_description");
  const primary = around && String(around.id ?? "") === String(id) ? around : null;
  const photosObj = objectWith(html, "listing_photos");
  const chosen = mergeObjects(mergeObjects(sameId, photosObj), primary);
  if (chosen && chosen.marketplace_listing_title) return toDetail(chosen, id);
  if (sameId) return toDetail(sameId, id);
  if (primary) return toDetail(primary, id);
  if (objects[0]) return toDetail(objects[0], id);
  const err = new Error("listing not found");
  err.status = 404;
  throw err;
}

export async function sessionInfo(cookie) {
  const html = await getDoc(
    "https://www.facebook.com/marketplace/toronto/search?query=sofa&sortBy=creation_time_descend",
    cookie,
  );
  const listings = extractListings(html);
  const loggedIn = listings.length > 0;
  let userId = null;
  const m = cookie.match(/c_user=(\d+)/);
  if (m) userId = m[1];
  return {
    ok: loggedIn,
    userId,
    city: cityOf(extractListings(html)),
    sampleCount: listings.length,
    hasSession: /xs=/.test(cookie),
  };
}

const ALLOWED_IMAGE_HOSTS = [
  "fbcdn.net",
  "facebook.com",
  "fbsbx.com",
  "cdninstagram.com",
];

export async function fetchImage(url, cookie) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    const err = new Error("bad image url");
    err.status = 400;
    throw err;
  }
  if (!ALLOWED_IMAGE_HOSTS.some((h) => parsed.hostname.endsWith(h))) {
    const err = new Error("host not allowed");
    err.status = 400;
    throw err;
  }
  const res = await fetch(parsed.toString(), {
    headers: {
      "user-agent": DESKTOP_UA,
      accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      referer: "https://www.facebook.com/",
      "sec-fetch-dest": "image",
      "sec-fetch-mode": "no-cors",
      "sec-fetch-site": "same-site",
      ...(cookie ? { cookie } : {}),
    },
  });
  if (!res.ok) {
    const err = new Error(`image responded ${res.status}`);
    err.status = res.status === 404 ? 404 : 502;
    throw err;
  }
  return {
    contentType: res.headers.get("content-type") || "image/jpeg",
    body: Buffer.from(await res.arrayBuffer()),
  };
}

