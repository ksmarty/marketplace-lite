// Read-only Facebook Marketplace client. Every request here is a plain GET
// against facebook.com using the caller's own session cookies.

import {
  cityOf,
  extractListings,
  objectWith,
  toCard,
  toDetail,
} from "./parse.mjs";
import { browserDoc } from "./browser.mjs";
import {
  cityCoords,
  cityIdFor,
  geocode,
  haversine,
  nearbyCities,
  rememberCityId as persistCityId,
  suggestCities,
} from "./geo.mjs";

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
// Pages are re-read rarely: the feed does not move that fast, and every request
// is a request Facebook's scraper detection can count.
const CACHE_MS = 10 * 60 * 1000;

// Facebook flags accounts that send a burst of Marketplace requests and answers
// with a security check ("We suspect automated behavior on your account"). One
// request at a time, never closer than MIN_GAP_MS, plus a long cooldown once a
// check is seen, keeps the app well under that radar.
const MIN_GAP_MS = 2500;
const COOLDOWN_MS = 20 * 60 * 1000;
let lastAt = 0;
let blockedUntil = 0;
let chain = Promise.resolve();

function blockedError(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  const err = new Error(
    `Facebook is asking for a security check on your account, so the app is pausing for ${mins} min to let it clear. Retry after that — and keep the app to a few searches at a time.`,
  );
  err.code = "blocked";
  err.status = 503;
  err.retryAfterMs = ms;
  return err;
}

async function slot() {
  const run = chain.then(async () => {
    if (Date.now() < blockedUntil) throw blockedError(blockedUntil - Date.now());
    const wait = lastAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastAt = Date.now();
  });
  chain = run.catch(() => {});
  await run;
}

function markBlocked() {
  blockedUntil = Date.now() + COOLDOWN_MS;
}

/**
 * Called when a human has dealt with the security check by hand (see
 * server/challenge.mjs): the pause exists to keep the app off Facebook's radar,
 * and once the check is gone there is nothing left to wait for.
 */
export function clearBlock() {
  blockedUntil = 0;
  browserFirstUntil = 0;
  lastAt = 0;
}

// The fetch path is a hundredth of the cost of a browser, so it goes first.
// When Facebook answers it with a checkpoint, the same URL is retried in the
// shared browser: a real renderer with a real TLS fingerprint is a different
// client to their detection, and it is the only thing that can get past a
// challenge that is not on the account itself. Reading through the browser then
// sticks for a while, so the app does not pay a pointless 302 every search.
const BROWSER_READS = process.env.BROWSER_READS !== "0";
const BROWSER_GAP_MS = 2000;
let browserFirstUntil = 0;
let browserChain = Promise.resolve();
let browserLastAt = 0;

async function browserSlot() {
  const run = browserChain.then(async () => {
    const wait = browserLastAt + BROWSER_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    browserLastAt = Date.now();
  });
  browserChain = run.catch(() => {});
  await run;
}

async function browserDocFor(url, cookie) {
  await browserSlot();
  const doc = await browserDoc(url, { cookie });
  if (doc.url.includes("/checkpoint/")) {
    markBlocked();
    throw blockedError(COOLDOWN_MS);
  }
  if (!doc.html.includes("__isMarketplaceListingRenderable") && !doc.html.includes("redacted_description")) {
    if (/login_form|royal_login_form/.test(doc.html)) {
      const err = new Error("Your Facebook session expired — sign in again.");
      err.code = "session";
      err.status = 401;
      throw err;
    }
    if (/XCheckpointFBScrapingWarningController|"s":"\/checkpoint\//.test(doc.html)) {
      markBlocked();
      throw blockedError(COOLDOWN_MS);
    }
  }
  return doc.html;
}

async function httpDoc(url, cookie) {
  await slot();
  const res = await fetch(url, { headers: headers(cookie), redirect: "follow" });
  if (!res.ok) {
    const err = new Error(`facebook responded ${res.status}`);
    err.status = res.status === 404 ? 404 : 502;
    throw err;
  }
  // A blocked or signed-out account does not fail loudly: Facebook answers 200
  // with a shell that has no listing objects, which parses as "no results" and
  // makes the app look empty. Detect it and say what is actually wrong.
  if ((res.url || url).includes("/checkpoint/")) {
    markBlocked();
    throw blockedError(COOLDOWN_MS);
  }
  const html = await res.text();
  if (!html.includes("__isMarketplaceListingRenderable") && !html.includes("redacted_description")) {
    if (/login_form|royal_login_form/.test(html)) {
      const err = new Error("Your Facebook session expired — sign in again.");
      err.code = "session";
      err.status = 401;
      throw err;
    }
    if (/XCheckpointFBScrapingWarningController|"s":"\/checkpoint\//.test(html)) {
      markBlocked();
      throw blockedError(COOLDOWN_MS);
    }
  }
  return html;
}

export async function getDoc(url, cookie) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.html;

  // While the check is standing, both transports have just been refused, so
  // answering from the cooldown is both instant and polite: nothing is sent to
  // Facebook until it has had time to clear.
  if (Date.now() < blockedUntil) throw blockedError(blockedUntil - Date.now());

  const preferBrowser = BROWSER_READS && Date.now() < browserFirstUntil;
  let html;
  if (preferBrowser) {
    try {
      html = await browserDocFor(url, cookie);
    } catch (err) {
      // A missing or broken browser must not take the fetch path down with it.
      if (err?.code === "blocked" || err?.code === "session") throw err;
      html = await httpDoc(url, cookie);
      browserFirstUntil = 0;
    }
  } else {
    try {
      html = await httpDoc(url, cookie);
    } catch (err) {
      if (!BROWSER_READS || err?.code !== "blocked") throw err;
      html = await browserDocFor(url, cookie);
      // The browser got through, so the fetch path was the thing being
      // challenged. Drop the cooldown and keep reading with the browser.
      blockedUntil = 0;
      browserFirstUntil = Date.now() + CACHE_MS;
    }
  }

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

// Facebook reports boroughs and former municipalities as the listing's city,
// so "Brooklyn" has to answer "New York" and "Scarborough" has to answer
// "Toronto" or a perfectly good search page looks like a failed match.
const SUB_CITY = {
  // Boroughs of one city page. Keep this list tight: Mississauga, Brampton and
  // Burnaby are their own cities, and aliasing them to Toronto or Vancouver
  // made a failed slug look like a successful match.
  brooklyn: "newyork",
  queens: "newyork",
  bronx: "newyork",
  statenisland: "newyork",
  manhattan: "newyork",
  scarborough: "toronto",
  etobicoke: "toronto",
  northyork: "toronto",
  eastyork: "toronto",
  york: "toronto",
  verdun: "montreal",
  lasalle: "montreal",
};

function squash(s) {
  const key = String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return SUB_CITY[key] ?? key;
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

export function slugCandidates(input, hint = null) {
  const raw = String(input || "").trim();
  if (!raw) return [];
  if (/^\d{6,}$/.test(raw)) return [raw];
  const base = slugifyCity(raw);
  const out = new Set();
  for (const alias of CITY_ALIASES[base.replace(/-/g, "")] ?? []) out.add(alias);
  out.add(base);
  out.add(base.replace(/-/g, ""));
  if (base.startsWith("st-")) out.add("saint-" + base.slice(3));
  if (base.startsWith("saint-")) out.add("st-" + base.slice(6));
  if (base.startsWith("mount-")) out.add("mt-" + base.slice(6));
  if (base.startsWith("fort-")) out.add("ft-" + base.slice(5));
  // Smaller towns only resolve with a province/state suffix: `mississauga` falls
  // back to the account's home city, `mississauga-on` finds Mississauga.
  const suffixes = hint ? [hint, "on", "bc", "ab", "qc"] : ["on", "bc", "ab", "qc"];
  for (const suffix of suffixes) {
    const full = `${base}-${suffix}`;
    if (full !== base) out.add(full);
  }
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

/**
 * Facebook's search page sitemap is one page only: `?page=`, `&after=` and
 * `&cursor=` are all ignored, and the GraphQL endpoint cannot be replayed
 * (the SSR page ships no fb_dtsg/doc_id). Infinite scroll is therefore
 * synthesised from independent sources that each return a different set.
 *
 * Relevance caveat, measured: an UNSORTED search honours the query (searching
 * "echo dot" returned 15 of 15 matches), but the moment `sortBy=` is added
 * Facebook returns the whole city in that order with only a few of the matching
 * listings at the top — "echo dot" sorted by price came back as monitors, a
 * camera and a printing press. So "auto" is the unsorted page, and any page
 * fetched with an explicit sort is filtered down to listings whose title
 * actually carries a word from the query.
 */

/** The sort values the UI can ask for; anything else means Marketplace's own order. */
function sortParam(sort) {
  const s = String(sort || "").toLowerCase();
  if (s === "new" || s === "newest" || s === "creation_time_descend") {
    return "creation_time_descend";
  }
  if (s === "price" || s === "cheap" || s === "price_asc" || s === "price_ascend") {
    return "price_ascend";
  }
  if (s === "price_desc" || s === "price_descend" || s === "expensive") {
    return "price_descend";
  }
  if (s === "distance" || s === "distance_ascend") return "distance_ascend";
  return null;
}

const STOP_WORDS = new Set(["the", "and", "for", "with", "any", "all", "sale"]);

function queryWords(query) {
  return String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function matchesQuery(title, words) {
  if (!words.length) return true;
  const t = String(title || "").toLowerCase();
  return words.some((w) => t.includes(w));
}

function isFreePrice(price) {
  if (price === null || price === undefined || price === "") return true;
  if (typeof price === "number") return price <= 0;
  return /^free$/i.test(String(price).trim()) || /^\D*0(\.0+)?$/.test(String(price).trim());
}

function pageSources({ slug, query, sort, areaCity, radius }) {
  const sources = [];
  const words = queryWords(query);
  if (query && sort) {
    const other = sort === "price_ascend" ? "creation_time_descend" : "price_ascend";
    sources.push({ slug, query, sort: other, match: words });
    sources.push({ slug, query, sort: "price_descend", match: words });
  }
  // A city feed has no second page of its own, so browsing scrolls into the
  // surrounding market instead — which is what the real Marketplace feed shows
  // anyway (a Toronto page carries Hamilton and Mississauga listings). The same
  // goes for a search: the neighbouring cities' pages honour the query, so they
  // are the honest way to keep scrolling past the first screenful.
  const reach = Number(radius) || 0;
  const spread = reach > 0 ? Math.min(reach, 120) : 80;
  if (areaCity) {
    for (const n of nearbyCities(areaCity, spread).slice(0, 3)) {
      // Use the learned city page id when we have it: a bare slug for a town
      // Facebook does not recognise serves the global home feed, which would
      // sprinkle Hamilton, St Catharines and even Brooklyn into a Toronto browse.
      const s = cityIdFor(n.name) ?? slugifyCity(n.name);
      if (!s || s === slug) continue;
      sources.push({
        slug: s,
        query: query || "",
        sort: query ? sort : null,
        expect: n.name,
        match: query && sort ? words : null,
      });
    }
  }
  return sources;
}

async function fetchObjects(step, cookie) {
  try {
    const html = await getDoc(searchUrl(step.slug, step.query, step.sort), cookie);
    const objects = extractListings(html);
    // A seed city we could not resolve to a page id serves the global home feed;
    // keep only the listings actually in that city rather than sprinkling
    // unrelated cities into the result.
    if (!step.expect) return objects;
    return objects.filter((o) => squashMatch(o?.location?.reverse_geocode?.city || "", step.expect));
  } catch {
    return [];
  }
}

// Facebook only scopes the AREA FEED to a city when the slug is one it
// recognises (toronto, hamilton, …). Slugs like `vancouver` fall back to the
// mixed home feed. Every listing carries the real city PAGE id, so once one is
// seen the numeric path /marketplace/<id>/ is deterministic — cache it.
const cityIdCache = new Map(); // squashed city name -> page id

function cityIdFrom(objects, raw) {
  for (const o of objects ?? []) {
    const rg = o?.location?.reverse_geocode;
    const page = rg?.city_page;
    if (!page?.id) continue;
    if (squashMatch(rg?.city || "", raw) || squashMatch(page?.display_name || "", raw)) {
      return String(page.id);
    }
  }
  return null;
}

function rememberCityId(city, slug) {
  if (city && /^\d+$/.test(String(slug || ""))) {
    cityIdCache.set(squash(city), String(slug));
    persistCityId(city, slug); // survives a restart, so the next lookup is one request
  }
}

async function oneCandidate(slug, { raw, query, sort, cookie }) {
  try {
    const html = await getDoc(searchUrl(slug, query, sort), cookie);
    const objects = extractListings(html);
    const city = cityOf(objects);
    // A city page (numeric id) is authoritative even when its first listings come
    // from the neighbouring town — Facebook files Richmond Hill under Markham and
    // Gatineau under Ottawa. So a page counts as matched when the requested city
    // appears at all, not only when it is the majority.
    const hasRequested =
      !!raw &&
      objects.some((o) => squashMatch(o?.location?.reverse_geocode?.city || "", raw));
    const matched = !raw || squashMatch(city, raw) || hasRequested;
    // "Brooklyn" is the same page as New York, but a chip that reads Brooklyn
    // when the user asked for New York is just confusing: prefer the request.
    const literal = (v) =>
      String(v || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
    const sameName = literal(city) === literal(raw);
    return {
      area: {
        requested: raw || null,
        slug,
        // show the city Facebook reports, unless it is just the neighbouring
        // majority — then fall back to what the caller asked for
        city: sameName ? city : hasRequested ? null : city,
        matched,
      },
      objects,
      fetchedAt: Date.now(),
    };
  } catch (err) {
    return { error: err };
  }
}

async function primaryPage({ raw, cands, query, sort, cookie }) {
  const ctx = { raw, query, sort, cookie };
  let lastError = null;
  let best = null;
  const queue = cands.slice();

  // Candidates are tried one at a time. They used to be raced two-wide for a
  // faster area switch, but every extra request is a request Facebook's scraper
  // detection counts, and a known city resolves in a single request anyway.
  while (queue.length) {
    const slug = queue.shift();
    for (const result of [await oneCandidate(slug, ctx)]) {
      if (result.error) {
        lastError = result.error;
        continue;
      }
      if (!best || (!best.objects.length && result.objects.length)) best = result;
      if (!result.objects.length) continue;
      if (result.area.matched) {
        rememberCityId(result.area.city, result.area.slug);
        const learned = cityIdFrom(result.objects, raw);
        if (learned) rememberCityId(result.area.city, learned);
        return result;
      }
    }
  }

  if (best && raw) {
    const id =
      cityIdCache.get(squash(raw)) ?? (best.objects.length ? cityIdFrom(best.objects, raw) : null);
    if (id && String(id) !== String(best.area.slug)) {
      const retry = await oneCandidate(String(id), ctx);
      if (!retry.error && retry.objects.length && squashMatch(retry.area.city, raw)) {
        rememberCityId(retry.area.city, id);
        best = retry;
      } else if (retry.error) {
        lastError = retry.error;
      }
    }
  }
  if (best) return best;
  if (lastError) throw lastError;
  return {
    area: { requested: raw || null, slug: cands[0], city: null, matched: false },
    objects: [],
    fetchedAt: Date.now(),
  };
}

function summarize({
  primary,
  areaCity,
  areaCoords,
  objects,
  radius,
  ageDays,
  page,
  total,
  source,
  match = null,
  hideFree = false,
}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const minTime = ageDays > 0 ? nowSec - Number(ageDays) * 86400 : 0;
  const seen = new Set();
  const listings = [];
  for (const o of objects) {
    const card = toCard(o);
    if (!card || !card.id || seen.has(String(card.id))) continue;
    seen.add(String(card.id));
    if (minTime && (!card.createdTime || card.createdTime < minTime)) continue;
    const km =
      areaCoords && card.city ? haversine(areaCoords, cityCoords(card.city)) : null;
    // Inside a chosen radius only listings whose distance we actually know can
    // be kept — otherwise the filter would silently pass everything.
    if (Number(radius) > 0 && (km == null || km > Number(radius))) continue;
    // Sorted pages mix in recommendations; keep only what was asked for.
    if (match && !matchesQuery(card.title, match)) continue;
    if (hideFree && isFreePrice(card.price)) continue;
    listings.push(km == null ? card : { ...card, km });
  }
  return {
    area: {
      ...primary.area,
      city: areaCity,
      coords: areaCoords,
      radius: Number(radius) || null,
    },
    listings,
    page,
    source,
    next: page + 1 < total,
    fetchedAt: Date.now(),
  };
}

export async function search({
  city,
  query,
  sort,
  cookie,
  radius = 0,
  ageDays = 0,
  page = 0,
  hideFree = false,
}) {
  // "auto" (or anything unknown) means no `sortBy`, which is the only order in
  // which Facebook still respects the query.
  const sortedBy = sortParam(sort);
  const words = sortedBy && query ? queryWords(query) : null;
  const raw = String(city || "").trim();
  const geo = raw ? await geocode(raw) : null;
  // A known city page id is exact and city-scoped, so it skips slug guessing
  // entirely (one request instead of a race between guessed slugs).
  const knownId = raw ? cityIdFor(raw) : null;
  const cands = raw
    ? knownId
      ? [knownId]
      : slugCandidates(raw, geo?.region ?? null)
    : ["toronto"];
  const primary = await primaryPage({ raw, cands, query, sort: sortedBy, cookie });
  const areaCity = primary.area.city || (raw ? raw : null);
  const areaCoords = areaCity ? await geocode(areaCity) : null;
  const sources = pageSources({
    slug: primary.area.slug,
    query,
    sort: sortedBy,
    areaCity,
    radius,
  });
  const total = sources.length + 1;

  if (page <= 0) {
    return summarize({
      primary,
      areaCity,
      areaCoords,
      objects: primary.objects,
      radius,
      ageDays,
      page: 0,
      total,
      source: { slug: primary.area.slug, query, sort: query ? sortedBy : null },
      match: words,
      hideFree,
    });
  }

  const step = sources[page - 1];
  const objects = step ? await fetchObjects(step, cookie) : [];
  return summarize({
    primary,
    areaCity,
    areaCoords,
    objects,
    radius,
    ageDays,
    page,
    total,
    source: step ?? null,
    match: step?.match ?? null,
    hideFree,
  });
}

/** Place-name autocomplete for the city editor (no network). */
export function citySuggestions(query, limit = 8) {
  return suggestCities(query, limit);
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

  // Seller rating and the coarse map point live in their own objects on the
  // item page: `seller_stats` holds the five-star average, while `latitude`
  // here is the city centre Facebook associates with the listing — the last
  // resort when the listing object has no pin of its own.
  const stats = objectWith(html, "seller_stats");
  const ratingSource =
    (stats && stats.five_star_ratings_average != null ? stats : null) ??
    objectWith(html, "five_star_ratings_average");
  const point = objectWith(html, "latitude");
  const place = objectWith(html, "location_text");
  const rating =
    ratingSource && ratingSource.five_star_ratings_average != null
      ? {
          average: Number(ratingSource.five_star_ratings_average),
          count: Number(ratingSource.five_star_total_rating_count_by_role ?? 0),
        }
      : null;
  const placeText = (place && place.location_text && place.location_text.text) || null;
  const cityPoint =
    point && Number(point.latitude) && Number(point.longitude)
      ? { lat: Number(point.latitude), lon: Number(point.longitude) }
      : null;
  const detail = (o) => {
    const base = toDetail(o, id);
    // `source` is what lets the sheet say whether the pin is the area the
    // seller chose or just the middle of their city.
    const coords = base.pin
      ? { ...base.pin, source: "listing" }
      : cityPoint
        ? { ...cityPoint, source: "city" }
        : null;
    return { ...base, rating, coords, place: placeText || base.place || null };
  };

  if (chosen && chosen.marketplace_listing_title) return detail(chosen);
  if (sameId) return detail(sameId);
  if (primary) return detail(primary);
  if (objects[0]) return detail(objects[0]);
  const err = new Error("listing not found");
  err.status = 404;
  throw err;
}

/**
 * Whether a thread already exists for this listing, straight from the item
 * payload. One server-rendered fetch instead of a browser round trip, and it
 * answers for threads started outside this app too — the flag is the account's
 * own history, not something the app recorded.
 */
export async function messagedFor(id, cookie) {
  try {
    const detail = await item(id, cookie);
    return typeof detail.messaged === "boolean" ? detail.messaged : null;
  } catch {
    return null;
  }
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

