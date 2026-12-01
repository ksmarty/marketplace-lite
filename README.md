# Market

[![CI](https://github.com/ksmarty/marketplace-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/ksmarty/marketplace-lite/actions/workflows/ci.yml)
[![Publish image](https://github.com/ksmarty/marketplace-lite/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/ksmarty/marketplace-lite/actions/workflows/docker-publish.yml)

A Facebook Marketplace client for iPhone, installable as a PWA.

Search any city's Marketplace, browse the listings, see what you have already
looked at or messaged about, hide the ones you are done with, and message
sellers. Reading is plain `GET` requests; the only write is a message you send
yourself, and only if you switch that on.

- Search, or tap the area chip to switch city — typeahead suggestions, remembers
  where you were, works across Canada and the US.
- Sort, distance and posted-within pickers that open a list of values instead of
  cycling through them. Sort offers **Auto** (Marketplace's own relevance order,
  the default), Newest, Lowest price and Highest price — the order is applied
  here to results already filtered to your query, so a sort never drags in
  unrelated listings.
- Compact icon chips for distance, posted-within, sort and *No free* (a car for
  the distance — a number appears beside it once a radius is set — and the free
  stuff and keeps its setting), next to a full-width area chip that never
  truncates the city name. Every icon in the app comes from
  [Lucide](https://lucide.dev) (`lucide-react`, ISC) rather than hand-drawn
  paths, so weights and corners match across chips, cards and the sheet bar.
- Infinite scroll. Each scroll pulls another slice from a different sort order,
  then from the neighbouring cities inside your radius.
- Photos open over the screen but inside the safe area — under the dynamic
  island, above the home indicator — with the same shot blurred behind them, so
  nothing is cropped differently from the thumbnail. Swipe between them under
  the finger, pinch to zoom up to 6x and pan while zoomed; a double tap zooms in
  and out, one tap hides the chrome. One photo does not page at all.
- The detail sheet says what it is doing while it loads, then shows the
  description, seller rating, map and how long ago it was posted ("Yesterday",
  "2 Weeks", "5 Months"), with the place Facebook attaches ("Toronto, ON").
  The map is a picture, not a second app: a tap opens Google Maps directly
  through an anchor laid over it, and a line under it says whether the pin is
  the seller's own area or just the middle of their city.
- Card layout puts the price, the title and then the place on the bottom edge,
  with the slack above it. The pin button owns the top right corner, the age the
  bottom left, and both states are icons in the bottom right — a blue speech
  bubble for messaged, a grey eye for viewed — so no word competes with the
  price or the title. A listing you messaged about counts as seen too: the
  thread is proof it was opened, so the eye is there even if nothing stored it
  as viewed.
- Every listing you open is remembered as viewed — a card carries an eye badge
  in its photo corner and a dimmed title. The blue bubble covers threads
  started outside the app too: a listing's own payload carries
  `all_message_threads.is_empty`, so one server-rendered fetch answers it — no
  browser round trip, and the answer is cached per listing.
- Star a listing to keep it at hand, share it from the button under the star
  (the system share sheet, or a copied link), hide one to stop seeing it. Both lists live
  in Settings, alongside Viewed and Messaged. The Viewed list has **Hide all**,
  which hides everything you have already opened in one tap and closes the list
  so you can see the feed without them.
- Recent searches and city suggestions are full-width rows, so a long place
  name is readable and easy to hit. Focusing the search box hides the grid and
  leaves only those past searches; a clear button sits inside the field on the
  right.
- Two icon chips cut the noise: *no free* (a struck-out dollar) and *no seen*
  (an eye with a line through it), which drops every listing you have already opened. The
  location chip names the city you picked, not the one the last request
  happened to return, so it never falls back to the word "Area" while loading.
- The listing footer is only what acts: hide, send, and *Open chat* when a
  thread already exists. No inline conversation to keep in sync.
- Settings ends with the build number and one diagnostic line:
  `393×852 · box 852 · s852 v852 t0 b0` — the viewport the page reports, the box
  the app lays itself out in, the height the screen claims, the visual viewport,
  and the two safe-area insets. They should agree; when `box` or `v` is smaller
  than `s`, the phone handed back a short web view and it says so — the
  difference between a short web view and a layout bug.
- **No `apple-mobile-web-app-status-bar-style`.** Asking for
  `black-translucent` is what put a band of empty screen under the app: WebKit
  shifts the whole view up by the height of the status bar (59px on a Dynamic
  Island phone) and no height value lands correctly. Left unset, iOS reserves
  the status bar itself and gives the web view the rest of the screen.
- The height of the app is measured, never guessed. `100vh` and `100dvh` both
  come back short on a phone and leave a band of nothing below the app. A small
  script in `index.html` reads the tallest of the document and visual viewports
  before the first paint and publishes it as `--app-height`; the shell, the
  sheet, the settings screen, the photo viewer and the action bar are all sized
  from that one number, and it follows the current reading rather than a cached
  maximum, so a canvas that shrinks never has its bar pushed off the bottom.
  (Same technique as portainer-mobile and TaskTick.)
- The document itself never scrolls: the body is pinned to that measured box,
  the app is one box tall, and the feed has its own scroller. That is why a
  swipe that starts on a listing's footer cannot bounce the page, why dragging
  there cannot move the sheet, and why a sheet can never open part way up the
  screen. The action bar is positioned against the sheet's bottom edge, so it
  lands on the same edge the sheet reaches.
- A listing's photos still accept a vertical drag (`touch-action: pan-x pan-y`),
  so the listing scrolls from the photo, not just from the text below it.
- If Facebook signs the saved session out, the app says so and offers to sign in
  again instead of pretending the area is empty.
- If Facebook answers with a security check (it does this to IPs that request a
  lot in a short time), the app says so and offers two buttons: *Handle the
  check*, which shows you the page Facebook is showing the server (with a
  *Refresh* that waits for it to finish drawing) so you can tap
  through it yourself, and *Skip the wait*, which clears the pause and asks
  again. Requests are one at a time, at least 2.5 s apart, and pages are cached
  for 10 minutes, so ordinary browsing stays well under the limit.
- The Settings sheet shows the version you are running, and has a *Security
  check* row that opens the same screen at any time.

## Run

```bash
npm install
npm run build      # typecheck + bundle
npm start          # Express on :8787, serving dist/ and the read-only API
```

For development with hot reload: `npm run dev` (API on :8787, Vite on :5173,
`/api` proxied).

### Layout test

The iPhone safe area is invisible to a desktop browser — `env(safe-area-inset-top)`
reports `0` — so a bar drawn under the dynamic island looks correct everywhere
except on the phone. `npm run test:layout` builds nothing, serves `dist/` with a
stubbed API and a real Chromium, overrides the insets to the values an iPhone
15 Pro reports (59 top / 34 bottom), then checks that the controls are not just
drawn below the island but actually receive the tap:

```bash
npm run build && npm run test:layout
```

It covers the search bar, the listing sheet (photo, pin and close), the photo
viewer and the action bar's home-indicator padding, and exits non-zero with the
failing line. Set `CHROME_PATH` when Chromium is not at `/usr/bin/chromium`;
CI runs it against the runner's Google Chrome.

## Run in Docker

Every push to `main` publishes an image, so the install is a pull, not a build.
Drop this in `docker-compose.yml` and run `docker compose up -d`:

```yaml
services:
  market:
    image: ghcr.io/ksmarty/marketplace-lite:latest
    restart: unless-stopped
    ports:
      - "8787:8787"
```

App on `http://<host>:8787`. Pin a version (`:1.0`, `:1.0.1`) instead of
`:latest` if you would rather upgrade deliberately. Images are `linux/amd64`
only and, if you fork and push your own, are private by default — `docker login
ghcr.io` with a `read:packages` token first.

Building from source instead — comment out `image:` in `docker-compose.yml`,
uncomment `build: .`, then:

```bash
docker compose up -d --build market
```

The image bundles a browser — Playwright's chromium **headless shell**, not the
distro's full `chromium` package — so email/password sign-in works inside the
container too, and there is still only one service. That choice is about size:
the headless build needs no GTK, no window manager and almost no fonts, and it
takes the image from roughly 970 MB to 570 MB. The browser needs a writable
`HOME` (the image sets it to `/home/app`) and a reasonable `/dev/shm` — the
compose file gives it 1 GB via `shm_size`; if it cannot start, sign-in falls
back to cookie import. `CHROMIUM_PATH` still overrides the binary if you would
rather ship your own.

One browser, on demand: the container runs a single headless Chromium, started
the first time something needs it (sign-in, reading a Messenger thread, or a
page read as a fallback) and shut down again after `BROWSER_IDLE_MS`
milliseconds of no work — five minutes by default. So an idle install holds no
browser memory; the next action pays roughly two seconds and the UI says
"Starting the browser…" while it does. `BROWSER_IDLE_MS=0` keeps it up for the
life of the process, and `BROWSER_READS=0` stops it being used for page reads
(sign-in and threads still use it).
To install it on the iPhone, iOS needs an `https://` origin:
either set `MARKET_HOST` to a domain that points at the box and add the bundled
Caddy service (`MARKET_HOST=m.example.com docker compose up -d`), or skip the
domain and use `tailscale serve https / http://127.0.0.1:8787`.
Then open the URL in Safari and use Share → Add to Home Screen.

## Sign in

Two ways, both stored in `localStorage` and never sent anywhere except Facebook:

1. **Email + password + 2FA code.** The server drives Facebook's own mobile
   login page in a headless Chromium (`server/auth.mjs`), waits for your
   authenticator prompt, and hands back the resulting session cookies. Tick
   *Remember password* to keep the email and password on the device in
   `ml.creds` (scrambled, not encrypted — the key ships in the bundle, so treat
   it as a convenience for a device you control, not as secure storage). Untick
   it and the saved copy is deleted. The 2FA code is always asked for again.
2. **Cookie import.** Paste a `c_user=…; xs=…; datr=…` cookie header copied from
   a logged-in facebook.com tab. Useful when Facebook demands a checkpoint on a
   new browser.

The session lands in `localStorage` under `ml.session`, so the app stays signed
in until you sign out or Facebook expires the cookies. Settings → *Copy token*
puts that cookie header on the clipboard in the `c_user=…; xs=…` form other
tools expect, and *Import token* takes one back.

### When Facebook asks for a security check

Facebook sometimes answers Marketplace with *"We suspect automated behavior on
your account"* and redirects everything to `/checkpoint/`. That is not a login
problem and a different password or a generated 2FA code does not clear it — it
is a flag on the account/IP pair, usually from a burst of requests.

The app does not just wait. The notice in the results area has two buttons:

- **Handle the check** — the server's own browser opens the challenge and the
  app streams a screenshot of it into a sheet. Tap the picture to click where
  you tapped, type into the box if the page asks for something, and press
  **Check** when you are done. If the page is a simple "we noticed unusual
  activity" prompt, **Solve it for me** presses the obvious button (Dismiss,
  Continue, OK…) for you. When the check is gone the app stores the refreshed
  cookie and reloads the listings by itself.
- **Skip the wait** — clears the pause and asks Facebook right away, for when
  you have already dealt with the prompt somewhere else.

One challenge session at a time; it expires after fifteen minutes of disuse.
Nothing is ever sent to Facebook on your behalf from that page except the taps
you make there.

Other things that help: let it clear (minutes to hours) and do not keep
retrying fast; open facebook.com in your own browser on the same account; run
the container on a normal home connection rather than a datacenter IP, which is
flagged far more often.

## Install on iPhone

Open the deployed URL in Safari → Share → **Add to Home Screen**. It launches
standalone with a dark status bar, and the service worker caches the shell (never
the API responses, which are session-bound). iOS captures the status-bar style
when the icon is added, so if the app was installed before the status-bar change,
remove the icon from the Home Screen and add it again — force-quitting alone
reuses the style you installed with.

## Sending messages

Two modes, switched in Settings → Sending.

- **Hand off** (default). *Message* copies a draft and opens the Marketplace
  inbox, so your own Messenger app sends it.
- **Send from app**. *Message* opens a dialog with the draft in it; the server
  posts what you leave there and only the *Send* in that dialog sends. Facebook
  has no supported API for Marketplace messages, so `server/messenger.mjs` opens
  the listing in a headless Chromium (the one already used for sign-in), presses
  the listing's own message button, types, presses Enter, then confirms the text
  landed in the thread. Afterwards the footer offers *Send again* and *Open
  chat*.
- **Open chat** is a plain link to `https://www.facebook.com/marketplace/inbox/`,
  so iOS hands it to the Facebook app through its universal link and you land on
  the Marketplace conversations, one tap from the thread. A per-listing thread
  link is not derivable: the item payload carries only
  `all_message_threads:{is_empty}`, the open Messenger dock exposes no link to
  itself, `/messages/t/<id>` stays on the inbox and messenger.com needs its own
  cookies. `m.me/<sellerId>` is why an earlier build opened a seller's profile,
  and `target="_blank"` is why it left a blank page behind.

Nothing else in this app writes. Searching, opening listings and hiding are all
local or plain GETs.

## What it stores locally

| key         | contents                                              |
| ----------- | ----------------------------------------------------- |
| `ml.session`| cookie header, display name, user id, home city        |
| `ml.viewed` | listings you have opened, with a snapshot for the list  |
| `ml.messaged`| listings you messaged, + the seller id                 |
| `ml.hidden` | listings you hid, with a snapshot for the settings list |
| `ml.pinned` | listings you starred, with a snapshot                   |
| `ml.history`| your last few searches, shown under the search box       |
| `ml.prefs`  | last city, sort, query, distance, age and send mode     |
| `ml.email`  | your email, so sign-in is pre-filled                    |

## How the data is read

`server/fb.mjs` replays a desktop Chrome request against
`https://www.facebook.com/marketplace/<city>/[search?query=…]` and
`server/parse.mjs` pulls the server-rendered listing objects out of the
document. Photos are proxied through `/api/img` because `scontent.*.fbcdn.net`
refuses requests without the session cookies.

Notes and limits, all measured:

- A blank query browses the city feed; `/search` with no query renders nothing.
- `sortBy=creation_time_descend|price_ascend|price_descend|distance_ascend` all
  work, but **adding `sortBy` throws the query away**: measured on "echo dot" in
  Toronto, the unsorted page had 15 listings and all 15 matched, while
  `creation_time_descend` returned the whole city in date order (6 of 24
  matched) and the price orders mixed in monitors and cars. So no `sortBy` is
  sent unless you pick a sort, and a picked sort is applied locally to results
  that still match the query.
- `radius`, `latitude` and `longitude` are ignored by Facebook, so the distance
  ring is computed here from the city's coordinates.
- **Cities resolve to a page id.** An unrecognised slug does not error — it
  silently serves the account's home feed, which is how `vancouver` ends up full
  of Toronto. So every listing's `city_page.id` is cached (and a table of ~76
  North American cities is baked in), the province-qualified slug
  (`mississauga-on`) is tried when a name is unknown, and the numeric
  `/marketplace/<id>/` path is used once known. Accents and boroughs are
  normalised ("Montréal" → montreal, Queens → newyork).
- Only 20–24 listings are in the document and there is no cursor to replay, so
  paging is done by asking again with a different sort order, then from the
  neighbouring city feeds inside your radius. That is why scrolling gets you
  further than one page of the real site without any GraphQL.
- Distance is city-level, the best Facebook exposes: listings carry the city, not
  a storefront location. Unknown cities are left out of a radius rather than
  silently passing the filter.
- An item page is ~2.6 MB and takes about a second; responses are cached in
  memory for ten minutes. Reading a Messenger thread drives the browser, so it
  takes ~10 s the first time (the app shows "Starting the browser…" while the
  shared Chromium comes up) and is cached for a minute after that.
- One request at a time, at least 2.5 s apart, because every request is
  something Facebook's scraper detection can count. If it does start asking for
  a security check, the app pauses for twenty minutes and shows a countdown
  instead of hammering the endpoint.
- If Facebook answers with the security-check wall anyway, the app retries that
  read once through the real browser, which presents a normal TLS/HTTP-2
  fingerprint instead of `fetch()`'s.

## API

Everything is a read except `POST /api/message`, which only runs when you turn
on *Send from app*. `GET /api/item/:id` is the interesting one: it returns the
seller's own pin (`location` / `item_location` in the listing, not the city
centre), `coords.source` = `listing` or `city`, and `messaged` straight from the
listing's `all_message_threads.is_empty`. Pass the session as `x-fb-cookie` (or `?cookie=`).

| endpoint                     | purpose                                  |
| ---------------------------- | ---------------------------------------- |
| `GET /api/health`            | liveness                                  |
| `GET /api/browser`           | is the shared browser up? (UI "starting…") |
| `GET /api/search?q=&city=&sort=&radius=&age=&page=&free=` | listings for a city (`sort` = `auto\|new\|price_asc\|price_desc`, `free=0` hides free) |
| `GET /api/item/:id`          | photos, description, seller, map pin, messaged flag for one listing |
| `GET /api/messaged?listingId=&sellerId=` | is there already a thread about this listing?        |
| `GET /api/thread?listingId=&sellerId=` | the Messenger conversation, if any |
| `GET /api/cities?q=`         | city typeahead                            |
| `GET /api/img?u=`            | image proxy with cookies                  |
| `GET /api/session`           | session probe (user id, resolved city)    |
| `POST /api/auth/start`       | email + password → `2FA` step             |
| `POST /api/auth/code`        | 2FA code → cookies                        |
| `POST /api/auth/import`      | cookie header → validated session         |
| `POST /api/message`          | send `{sellerId, listingId, text}` (opt-in) |
| `POST /api/challenge/open`   | open the security-check page in the browser |
| `GET /api/challenge/:id`     | what that page looks like right now        |
| `GET /api/challenge/:id/shot.png` | screenshot of it, for tapping        |
| `POST /api/challenge/:id/input` | replay a tap / keystroke / scroll      |
| `POST /api/challenge/:id/auto` | press the obvious button                |
| `POST /api/challenge/:id/check` | did it clear? returns the fresh cookie |
| `DELETE /api/challenge/:id`  | close it                                  |
| `POST /api/retry`            | clear the pause and ask Facebook again    |

## Releases

`.github/workflows/auto-increment.yml` runs on every push to `main`: it bumps the
patch version in `package.json`, commits it as `chore: release vX.Y.Z [skip
version]`, tags it `vX.Y.Z` with the commit list as the annotation, and then
dispatches `docker-publish.yml` and `release.yml` (a `GITHUB_TOKEN` push starts
no runs, so the dispatch is what actually fires them).

That publishes:

- `ghcr.io/ksmarty/marketplace-lite:X.Y.Z`, `:X.Y` and `:latest`
- a GitHub Release whose body is the tag annotation

## License

MIT — see [LICENSE](LICENSE). Not affiliated with, endorsed by or supported by
Meta. Use it on your own account and mind Facebook's terms.
