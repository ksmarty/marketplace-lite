// Parser for Facebook's server-rendered Marketplace payloads.
// The desktop document embeds JSON inside JS string blobs, so a slice sometimes
// arrives with one or more levels of backslash escaping; we peel layers until it
// parses, then pull out the fields the UI needs.

const UNESCAPE = /\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g;

function unescapeOnce(s) {
  return s.replace(UNESCAPE, (_m, g) => {
    if (g.length > 1 && (g[0] === "u" || g[0] === "x")) {
      return String.fromCharCode(parseInt(g.slice(1), 16));
    }
    if (g === "n") return "\n";
    if (g === "t") return "\t";
    if (g === "r") return "\r";
    return g;
  });
}

/** Parse a JSON object from a slice that may be escaped 0..3 times. */
function parseLoose(slice) {
  let s = slice;
  for (let i = 0; i < 4; i++) {
    try {
      const o = JSON.parse(s);
      if (o && typeof o === "object") return o;
    } catch {
      /* try one more unescape layer */
    }
    s = unescapeOnce(s);
  }
  return null;
}

/** Walk backwards to the `{` that opens the object containing `from`. */
function objectStartAt(s, from) {
  let depth = 0;
  const limit = Math.max(0, from - 400000);
  for (let j = from; j > limit; j--) {
    const c = s[j];
    if (c === "}") depth++;
    else if (c === "{") {
      if (depth === 0) return j;
      depth--;
    }
  }
  return -1;
}

/** Walk forward to the matching `}`; string-aware so braces in text do not count. */
function objectEndAt(s, start) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = start; j < s.length; j++) {
    const c = s[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}

function sliceObject(s, at) {
  const start = objectStartAt(s, at);
  if (start < 0) return null;
  const end = objectEndAt(s, start);
  if (end < 0) return null;
  return parseLoose(s.slice(start, end));
}

/**
 * Parse the JSON object enclosing a bare token (quotes excluded so both
 * `"token"` and the escaped `\"token\"` forms are found).
 */
export function objectWith(html, token) {
  let idx = 0;
  while (true) {
    const i = html.indexOf(token, idx);
    if (i < 0) return null;
    idx = i + token.length;
    const o = sliceObject(html, i);
    if (o) return o;
  }
}

/** Every distinct listing object embedded in a document, richest version wins. */
export function extractListings(html) {
  const byId = new Map();
  let idx = 0;
  const token = "__isMarketplaceListingRenderable";
  while (true) {
    const i = html.indexOf(token, idx);
    if (i < 0) break;
    idx = i + token.length;
    const o = sliceObject(html, i);
    if (!o || !o.marketplace_listing_title || !o.id) continue;
    const prev = byId.get(o.id);
    if (!prev || Object.keys(o).length > Object.keys(prev).length) byId.set(o.id, o);
  }
  return [...byId.values()];
}

function photoUri(p) {
  const uri = p?.image?.uri ?? p?.image?.uri_lo ?? null;
  return typeof uri === "string" && uri.includes("scontent") ? uri : null;
}

export function photoUris(o) {
  const list = [];
  for (const p of o?.listing_photos ?? []) {
    const u = photoUri(p);
    if (u && !list.includes(u)) list.push(u);
  }
  const primary = photoUri(o?.primary_listing_photo);
  if (primary && !list.includes(primary)) list.unshift(primary);
  return list;
}

function firstPhotoUri(o) {
  return photoUris(o)[0] ?? null;
}

export function priceText(o) {
  const p = o?.listing_price;
  const formatted =
    o?.formatted_price?.text ||
    p?.formatted_amount_zeros_stripped ||
    p?.formatted_amount ||
    null;
  if (p && p.amount != null && Number(p.amount) === 0) return "Free";
  if (formatted) return formatted;
  if (!p) return null;
  if (p.amount && Number(p.amount) > 0) return p.amount;
  return "Free";
}

function sellerOf(o) {
  const s = o?.marketplace_listing_seller ?? {};
  return {
    id: s.id != null ? String(s.id) : null,
    name: s.name ?? null,
  };
}

function placeOf(o) {
  const geo = o?.location?.reverse_geocode ?? {};
  const text = o?.location_text?.text ? String(o.location_text.text) : null;
  const parts = text
    ? text
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  return {
    city: geo.city ?? parts[0] ?? null,
    state: geo.state ?? parts[1] ?? null,
    // First segment of the location the seller attached: a neighbourhood when
    // Facebook renders one ("Scarborough, Toronto, ON"), otherwise the city.
    label: parts[0] || geo.city || null,
    // The whole string Facebook shows ("Toronto, ON") — always fuller than city.
    place: text || [geo.city, geo.state].filter(Boolean).join(", ") || null,
  };
}

export function toCard(o) {
  const seller = sellerOf(o);
  const place = placeOf(o);
  return {
    id: String(o.id),
    title: o.marketplace_listing_title,
    price: priceText(o),
    createdTime: Number(o.creation_time) || null,
    image: firstPhotoUri(o),
    city: place.city,
    state: place.state,
    area: place.label,
    place: place.place,
    sellerId: seller.id,
    sellerName: seller.name,
    sold: !!o.is_sold,
    pending: !!o.is_pending,
    live: o.is_live !== false,
  };
}

export function toDetail(o, fallbackId) {
  const base = toCard(o);
  const photos = photoUris(o);
  /*
   * The listing object carries its own map point, separate from the city the
   * search feed knows about: `location` (and its twin `item_location`) is the
   * area the seller picked, rounded to a couple of kilometres. Falling back to
   * the city centre is what made every listing look like it was posted in the
   * middle of town.
   */
  const lat = Number(o?.location?.latitude ?? o?.item_location?.latitude);
  const lon = Number(o?.location?.longitude ?? o?.item_location?.longitude);
  /*
   * `all_message_threads.is_empty` is the only server-side answer to "have I
   * talked to this seller about this listing": false means a thread exists.
   * Absent on older payloads, so it stays null rather than guessing false.
   */
  const threads = o?.all_message_threads;
  return {
    ...base,
    id: base.id || String(fallbackId),
    pin: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null,
    messaged: threads && typeof threads.is_empty === "boolean" ? !threads.is_empty : null,
    description:
      (o?.redacted_description?.text && String(o.redacted_description.text)) ||
      o?.description ||
      null,
    photos: photos.length ? photos : base.image ? [base.image] : [],
    delivery: Array.isArray(o?.delivery_types) ? o.delivery_types : [],
    seller: sellerOf(o),
  };
}

export function cityOf(listings) {
  const counts = new Map();
  for (const l of listings ?? []) {
    const c = l?.location?.reverse_geocode?.city;
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best = null;
  for (const [c, n] of counts) if (!best || n > best[1]) best = [c, n];
  return best ? best[0] : null;
}
