import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
/**
 * City coordinates and distances.
 *
 * Marketplace search results carry only a city name, never a per-item point
 * (the item page's latitude/longitude are the city centre — identical for every
 * listing in a city). So distance filtering is city-granular: geocode the
 * search city, geocode each listing's city, and compare.
 *
 * A baked table covers the common cases instantly; anything else falls back to
 * Nominatim (no API key needed, but it asks for a real User-Agent and polite
 * rates, so results are cached and lookups are best-effort).
 */

const CITY_TABLE = `
Toronto 43.6532 -79.3832
Mississauga 43.5890 -79.6441
Brampton 43.7315 -79.7624
Vaughan 43.8360 -79.4983
Markham 43.8561 -79.3370
Richmond-Hill 43.8828 -79.4403
Oakville 43.4675 -79.6877
Burlington 43.3255 -79.7990
Hamilton 43.2557 -79.8711
Milton 43.5183 -79.8774
Ajax 43.8509 -79.0204
Pickering 43.8354 -79.0867
Whitby 43.8975 -78.9426
Oshawa 43.8971 -78.8658
Newmarket 44.0592 -79.4613
Aurora 44.0001 -79.4504
King-City 44.0334 -79.6168
Stouffville 43.9706 -79.2496
Georgina 44.2963 -79.4356
East-Gwillimbury 44.1000 -79.3167
Bradford 44.1167 -79.5667
Innisfil 44.3000 -79.5833
Barrie 44.3894 -79.6903
Guelph 43.5448 -80.2482
Kitchener 43.4516 -80.4925
Waterloo 43.4643 -80.5204
Cambridge 43.3616 -80.3144
Brantford 43.1394 -80.2644
St-Catharines 43.1594 -79.2469
Niagara-Falls 43.0896 -79.0849
Welland 42.9922 -79.2483
Peterborough 44.3091 -78.3197
Kingston 44.2312 -76.4860
London 42.9849 -81.2453
Windsor 42.3149 -83.0364
Ottawa 45.4215 -75.6972
Gatineau 45.4765 -75.7013
Montreal 45.5019 -73.5674
Laval 45.6066 -73.7124
Longueuil 45.5312 -73.5181
Quebec-City 46.8139 -71.2080
Sherbrooke 45.4042 -71.8929
Trois-Rivieres 46.3432 -72.5477
Winnipeg 49.8951 -97.1384
Regina 50.4452 -104.6189
Saskatoon 52.1332 -106.6700
Calgary 51.0447 -114.0719
Edmonton 53.5461 -113.4938
Red-Deer 52.2681 -113.8112
Lethbridge 49.6956 -112.8451
Kelowna 49.8880 -119.4960
Kamloops 50.6745 -120.3273
Victoria 48.4284 -123.3656
Vancouver 49.2827 -123.1207
North-Vancouver 49.3200 -123.0724
North-Vancouver-District 49.3200 -123.0724
West-Vancouver 49.3667 -123.1667
Coquitlam 49.2838 -122.7932
Port-Coquitlam 49.2625 -122.7811
Port-Moody 49.2830 -122.8500
New-Westminster 49.2057 -122.9110
Surrey 49.1913 -122.8490
Delta 49.0847 -123.0585
Langley 49.1044 -122.6604
Maple-Ridge 49.2193 -122.6015
Pitt-Meadows 49.2210 -122.6890
White-Rock 49.0250 -122.8030
Abbotsford 49.0504 -122.3045
Chilliwack 49.1579 -121.9514
Squamish 49.7016 -123.1558
Whistler 50.1163 -122.9574
Nanaimo 49.1659 -123.9401
Vernon 50.2673 -119.2720
Penticton 49.4991 -119.5937
Kamloops 50.6745 -120.3273
Prince-George 53.9171 -122.7497
Pickering 43.8354 -79.0866
Ajax 43.8509 -79.0205
Whitby 43.8975 -78.9429
Milton 43.5183 -79.8774
Newmarket 44.0592 -79.4613
Aurora 44.0001 -79.4504
Bradford 44.1167 -79.5667
Stouffville 43.9700 -79.2450
Georgetown 43.6500 -79.9300
Bolton 43.8780 -79.7380
Orangeville 43.9195 -80.0940
Cambridge 43.3616 -80.3144
Stratford 43.3700 -80.9820
Sarnia 42.9745 -82.4066
Chatham 42.4048 -82.1910
Belleville 44.1628 -77.3832
Peterborough 44.3091 -78.3197
Orillia 44.6082 -79.4205
Brockville 44.5893 -75.6843
Cornwall 45.0183 -74.7299
Sault-Ste-Marie 46.5136 -84.3358
Timmins 48.4758 -81.3305
North-Bay 46.3091 -79.4608
Burnaby 49.2488 -122.9805
Richmond 49.1666 -123.1336
Surrey 49.1913 -122.8490
Coquitlam 49.2838 -122.7932
Langley 49.1044 -122.6604
Abbotsford 49.0504 -122.3045
Chilliwack 49.1579 -121.9515
Nanaimo 49.1659 -123.9401
New-York 40.7128 -74.0060
Brooklyn 40.6782 -73.9442
Queens 40.7282 -73.7949
Newark 40.7357 -74.1724
Jersey-City 40.7178 -74.0431
Philadelphia 39.9526 -75.1652
Boston 42.3601 -71.0589
Providence 41.8240 -71.4128
Hartford 41.7658 -72.6734
Buffalo 42.8864 -78.8784
Rochester 43.1566 -77.6088
Syracuse 43.0481 -76.1474
Albany 42.6526 -73.7562
Pittsburgh 40.4406 -79.9959
Cleveland 41.4993 -81.6944
Columbus 39.9612 -82.9988
Cincinnati 39.1031 -84.5120
Detroit 42.3314 -83.0458
Chicago 41.8781 -87.6298
Milwaukee 43.0389 -87.9065
Minneapolis 44.9778 -93.2650
Indianapolis 39.7684 -86.1581
St-Louis 38.6270 -90.1994
Nashville 36.1627 -86.7816
Louisville 38.2527 -85.7585
Washington 38.9072 -77.0369
Baltimore 39.2904 -76.6122
Richmond 37.5407 -77.4360
Norfolk 36.8508 -76.2859
Charlotte 35.2271 -80.8431
Atlanta 33.7490 -84.3880
Miami 25.7617 -80.1918
Fort-Lauderdale 26.1224 -80.1373
Tampa 27.9506 -82.4572
Orlando 28.5383 -81.3792
Jacksonville 30.3322 -81.6557
New-Orleans 29.9511 -90.0715
Memphis 35.1495 -90.0490
Birmingham 33.5186 -86.8104
Dallas 32.7767 -96.7970
Houston 29.7604 -95.3698
Austin 30.2672 -97.7431
San-Antonio 29.4241 -98.4936
Phoenix 33.4484 -112.0740
Tucson 32.2226 -110.9747
Las-Vegas 36.1699 -115.1398
Denver 39.7392 -104.9903
Salt-Lake-City 40.7608 -111.8910
Albuquerque 35.0844 -106.6504
Oklahoma-City 35.4676 -97.5164
Kansas-City 39.0997 -94.5786
Omaha 41.2565 -95.9345
Seattle 47.6062 -122.3321
Spokane 47.6588 -117.4260
Portland 45.5152 -122.6784
Sacramento 38.5816 -121.4944
San-Francisco 37.7749 -122.4194
Oakland 37.8044 -122.2712
San-Jose 37.3382 -121.8863
Fresno 36.7378 -119.7871
Los-Angeles 34.0522 -118.2437
San-Diego 32.7157 -117.1611
Long-Beach 33.7701 -118.1937
Anaheim 33.8366 -117.9143
Riverside 33.9806 -117.3755
Honolulu 21.3069 -157.8583
Anchorage 61.2181 -149.9003
`;

const table = new Map();
for (const line of CITY_TABLE.trim().split("\n")) {
  const [name, lat, lon] = line.trim().split(/\s+/);
  if (!name) continue;
  table.set(key(name), { lat: Number(lat), lon: Number(lon), name });
}

/** Normalise a place name for lookups: "St. CATHARINES" -> "stcatharines". */
export function key(name) {
  return String(name ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

const ALIASES = new Map([
  ["torontoontario", "toronto"],
  ["gta", "toronto"],
  ["greatertorontoarea", "toronto"],
  ["scarborough", "toronto"],
  ["northyork", "toronto"],
  ["etobicoke", "toronto"],
  ["york", "toronto"],
  ["eastyork", "toronto"],
  ["nyc", "newyork"],
  ["newyorkcity", "newyork"],
  ["manhattan", "newyork"],
  ["brooklynny", "brooklyn"],
  ["la", "losangeles"],
  ["sf", "sanfrancisco"],
  ["dc", "washington"],
  ["washingtondc", "washington"],
  ["vegas", "lasvegas"],
  ["philly", "philadelphia"],
  ["sd", "sandiego"],
  ["slc", "saltlakecity"],
  ["stcatharines", "stcatharines"],
  ["saintcatharines", "stcatharines"],
  ["steaches", "stcatharines"],
  ["quebeccity", "quebeccity"],
  ["villequebec", "quebeccity"],
]);

/** Distance in km between two {lat,lon} points. */
export function haversine(a, b) {
  if (!a || !b) return null;
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}

/** Synchronous lookup against the baked table (no network). */
export function cityCoords(name) {
  const k = key(name);
  if (!k) return null;
  const direct = table.get(k) ?? table.get(ALIASES.get(k) ?? "");
  if (direct) return { lat: direct.lat, lon: direct.lon };
  // "Toronto, ON" -> "toronto"
  const first = key(String(name).split(",")[0]);
  const viaFirst = table.get(first) ?? table.get(ALIASES.get(first) ?? "");
  if (viaFirst) return { lat: viaFirst.lat, lon: viaFirst.lon };
  // Facebook's city names often carry a qualifier the table does not:
  // "North Vancouver District", "Sault Ste. Marie". Drop the qualifier, then
  // whole trailing words, before giving up — a null here means "no distance".
  const STOP = new Set([
    "district", "city", "town", "municipality", "regional", "county",
    "township", "area", "metropolitan",
  ]);
  const words = first.split(" ").filter(Boolean);
  for (let n = words.length; n >= 1; n -= 1) {
    const cand = words.slice(0, n).filter((w) => !STOP.has(w)).join(" ");
    const row = cand ? table.get(cand) ?? table.get(ALIASES.get(cand) ?? "") : null;
    if (row) return { lat: row.lat, lon: row.lon };
  }
  return null;
}

const geocoded = new Map();
let lastNominatim = 0;

/**
 * Best-effort geocode for names missing from the table. Never throws and never
 * waits long: distance is a nice-to-have, so a slow lookup is skipped.
 */
const REGION_CODES = {
  ontario: "on",
  "british columbia": "bc",
  alberta: "ab",
  quebec: "qc",
  "québec": "qc",
  manitoba: "mb",
  saskatchewan: "sk",
  "nova scotia": "ns",
  "new brunswick": "nb",
  "newfoundland and labrador": "nl",
  "prince edward island": "pe",
  "new york": "ny",
  california: "ca",
  texas: "tx",
  florida: "fl",
  washington: "wa",
  illinois: "il",
  massachusetts: "ma",
  pennsylvania: "pa",
  ohio: "oh",
  michigan: "mi",
  georgia: "ga",
  arizona: "az",
  colorado: "co",
};

// Facebook qualifies ambiguous city slugs with a province/state code
// (`mississauga-on`, `brampton-on`), and those are the only slugs that resolve
// for the smaller towns. Nominatim's display_name tells us which code to try
// first, so a search costs one guessed slug instead of eight.
export function regionHint(display) {
  const text = String(display || "").toLowerCase();
  for (const [name, code] of Object.entries(REGION_CODES)) {
    if (text.includes(name)) return code;
  }
  return null;
}

export async function geocode(name, timeoutMs = 2500) {
  const hit = cityCoords(name);
  if (hit) return hit;
  const k = key(name);
  if (!k) return null;
  if (geocoded.has(k)) return geocoded.get(k);

  const wait = Math.max(0, lastNominatim + 1000 - Date.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();

  const url =
    "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" +
    encodeURIComponent(`${String(name)}, Canada, USA`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "user-agent": "marketplace-lite/1.0 (personal Marketplace client)",
        accept: "application/json",
      },
    });
    if (!res.ok) throw new Error(String(res.status));
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    const coords = row
      ? {
          lat: Number(row.lat),
          lon: Number(row.lon),
          region: regionHint(row.display_name),
        }
      : null;
    geocoded.set(k, coords);
    return coords;
  } catch {
    geocoded.set(k, null); // cache the miss so one dead name cannot stall searches
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Baked cities within `radiusKm` of the given name, nearest first. */
export function nearbyCities(name, radiusKm) {
  const origin = cityCoords(name);
  if (!origin || !radiusKm) return [];
  const out = [];
  const seen = new Set([key(name)]);
  for (const [k, c] of table) {
    if (seen.has(k)) continue;
    const km = haversine(origin, c);
    if (km == null || km > radiusKm || km < 1) continue;
    out.push({ name: c.name.replace(/-/g, " "), km });
  }
  out.sort((a, b) => a.km - b.km);
  return out;
}

/** Autocomplete suggestions for a partial place name, from the baked table. */
export function suggestCities(prefix, limit = 8) {
  const k = key(prefix);
  const all = [...table.values()].map((c) => c.name.replace(/-/g, " "));
  all.sort();
  if (!k) return all.slice(0, limit);
  const starts = all.filter((n) => key(n).startsWith(k));
  const contains = all.filter((n) => !starts.includes(n) && key(n).includes(k));
  return [...starts, ...contains].slice(0, limit);
}


// City page ids, learned from Facebook itself: every listing carries
// location.reverse_geocode.city_page.id, and only that numeric id is a canonical
// city-scoped handle. A slug silently falls back to the account's home feed when
// Facebook does not recognise it, which is why this table exists: one numeric
// request resolves any city here exactly, with no guessing.
export const CITY_IDS = {
  abbotsford: "112008808810771",
  ajax: "109412232411040",
  barrie: "110893392264912",
  belleville: "108625755829267",
  brampton: "110185085668702",
  brantford: "106069706098228",
  brooklyn: "108424279189115",
  burlington: "108043585884666",
  caledon: "106001812765356",
  calgary: "111983945494775",
  cambridge: "108451139178673",
  charlottetown: "115104881837942",
  chicago: "108659242498155",
  drummondville: "111250812228082",
  edmonton: "115976748413086",
  fredericton: "112068512144714",
  gatineau: "106245446080870",
  greatersudbury: "101877776521079",
  guelph: "106514426051396",
  halifax: "112227518795154",
  hamilton: "104011556303312",
  kamloops: "114995818516099",
  kelowna: "111949595490847",
  kingston: "105443806157102",
  kitchener: "104045032964460",
  laval: "112746445406043",
  lethbridge: "111969922163454",
  london: "107624535933778",
  longueuil: "110584048962146",
  losangeles: "110970792260960",
  markham: "108108762549844",
  miami: "108260802527498",
  miamibeach: "108260802527498",
  milton: "109493702409366",
  mississauga: "106262189412553",
  moncton: "102170323157613",
  montreal: "102184499823699",
  nanaimo: "110991578925336",
  newmarket: "109375499081852",
  newyork: "108424279189115",
  niagarafalls: "104083606294021",
  oakville: "104153936288668",
  oshawa: "114418101908145",
  ottawa: "109870912368806",
  peterborough: "107401009289940",
  pickering: "107499279280028",
  quebec: "114990258511923",
  quebeccity: "114990258511923",
  reddeer: "108504155838116",
  regina: "109369119081169",
  repentigny: "113200572024068",
  richmondhill: "104044692966512",
  saguenay: "302594032926496",
  saintjohn: "104072742961897",
  sanfrancisco: "114952118516947",
  sarnia: "106099112755478",
  saskatoon: "115362478475254",
  seattle: "110843418940484",
  sherbrooke: "116139965062971",
  stcatharines: "106063096092020",
  stjohns: "114111265266017",
  sudbury: "101877776521079",
  summerside: "108218109198981",
  sydney: "110884905606108",
  terrebonne: "108199205868986",
  thunderbay: "111551465530472",
  toronto: "110941395597405",
  troisrivieres: "110315092330541",
  vancouver: "114497808567786",
  vaughan: "105959272778333",
  victoria: "103135879727382",
  waterloo: "112763262068685",
  welland: "107451579284367",
  whitby: "105559566144042",
  windsor: "108634965827573",
  winnipeg: "112276732125400",
};

const LEARNED_FILE = new URL("../.cache/city-ids.json", import.meta.url);
let learnedIds = null;

function loadLearned() {
  if (learnedIds) return learnedIds;
  learnedIds = new Map();
  try {
    const raw = readFileSync(LEARNED_FILE, "utf8");
    for (const [k, v] of Object.entries(JSON.parse(raw))) learnedIds.set(k, String(v));
  } catch {
    // no cache yet: first run, or a read-only filesystem
  }
  return learnedIds;
}

export function cityIdFor(name) {
  const k = key(name);
  if (!k) return null;
  const direct = CITY_IDS[k] ?? loadLearned().get(k);
  if (direct) return direct;
  const alias = ALIASES.get(k);
  return alias ? CITY_IDS[alias] ?? loadLearned().get(alias) ?? null : null;
}

// Remember an id discovered at runtime so the next lookup needs no probing.
export function rememberCityId(name, id) {
  const k = key(name);
  if (!k || !/^\d{3,25}$/.test(String(id || ""))) return;
  if (CITY_IDS[k] === String(id)) return;
  const learned = loadLearned();
  if (learned.get(k) === String(id)) return;
  learned.set(k, String(id));
  try {
    mkdirSync(new URL("../.cache/", import.meta.url), { recursive: true });
    writeFileSync(LEARNED_FILE, JSON.stringify(Object.fromEntries(learned), null, 1));
  } catch {
    // persistence is best-effort; the in-memory map still works
  }
}
