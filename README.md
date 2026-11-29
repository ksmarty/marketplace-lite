# Market

[![CI](https://github.com/ksmarty/marketplace-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/ksmarty/marketplace-lite/actions/workflows/ci.yml)
[![Publish image](https://github.com/ksmarty/marketplace-lite/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/ksmarty/marketplace-lite/actions/workflows/docker-publish.yml)

A Facebook Marketplace client for iPhone, installable as a PWA.

Search any city's Marketplace, browse the listings, see what you have already
looked at or messaged about, hide the ones you are done with, and message
sellers. Reading is plain `GET` requests; the only write is a message you send
yourself, and only if you switch that on.

## Run

```bash
npm install
npm run build      # typecheck + bundle
npm start          # Express on :8787, serving dist/ and the read-only API
```

For development with hot reload: `npm run dev` (API on :8787, Vite on :5173,
`/api` proxied).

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

The image bundles Chromium, so email/password sign-in works inside the
container too. Chromium needs a writable `HOME` (the image sets it to
`/home/app`) and a reasonable `/dev/shm` — the compose file gives it 1 GB via
`shm_size`; if the browser cannot start, sign-in falls back to cookie import.
To install it on the iPhone, iOS needs an `https://` origin:
either set `MARKET_HOST` to a domain that points at the box and add the bundled
Caddy service (`MARKET_HOST=m.example.com docker compose up -d`), or skip the
domain and use `tailscale serve https / http://127.0.0.1:8787`.
Then open the URL in Safari and use Share → Add to Home Screen.

## Sign in

Two ways, both stored in `localStorage` and never sent anywhere except Facebook:

1. **Email + password + 2FA code.** The server drives Facebook's own mobile
   login page in a headless Chromium (`server/auth.mjs`), waits for your
   authenticator prompt, and hands back the resulting session cookies. The
   password is used once and never stored.
2. **Cookie import.** Paste a `c_user=…; xs=…; datr=…` cookie header copied from
   a logged-in facebook.com tab. Useful when Facebook demands a checkpoint on a
   new browser.

The session lands in `localStorage` under `ml.session`, so the app stays signed
in until you sign out or Facebook expires the cookies.

## Install on iPhone

Open the deployed URL in Safari → Share → **Add to Home Screen**. It launches
standalone with a dark status bar, and the service worker caches the shell (never
the API responses, which are session-bound).

## Sending messages

Two modes, switched in Settings → Sending.

- **Hand off** (default). *Message* copies a draft and opens `m.me/<seller>`, so
  your own Messenger app sends it.
- **Send from app**. The sheet grows a composer and a *Send* button; the server
  posts it for you. Facebook has no supported API for Marketplace messages, so
  `server/messenger.mjs` opens the listing in a headless Chromium (the one
  already used for sign-in), presses the listing's own message button, types,
  presses Enter, then confirms the text landed in the thread. *Send* asks for a
  second tap before anything leaves the device.

Nothing else in this app writes. Searching, opening listings and hiding are all
local or plain GETs.

## What it stores locally

| key         | contents                                              |
| ----------- | ----------------------------------------------------- |
| `ml.session`| cookie header, display name, user id, home city        |
| `ml.viewed` | listing ids you have opened                            |
| `ml.messaged`| listing ids you tapped **Message** on, + seller id    |
| `ml.hidden` | listings you hid, with a snapshot for the settings list |
| `ml.prefs`  | last city, sort, query and send mode                    |
| `ml.email`  | your email, so sign-in is pre-filled                   |

## How the data is read

`server/fb.mjs` replays a desktop Chrome request against
`https://www.facebook.com/marketplace/<city>/[search?query=…]` and
`server/parse.mjs` pulls the server-rendered listing objects out of the
document. Photos are proxied through `/api/img` because `scontent.*.fbcdn.net`
refuses requests without the session cookies.

Notes and limits, all measured:

- A blank query browses the city feed; `/search` with no query renders nothing.
- `sort=new` maps to `sortBy=creation_time_descend`, `sort=price` to
  `price_ascend`. Those work; `radius`, `latitude` and `longitude` are ignored
  by Facebook.
- Unknown city slugs silently fall back to the account's home city, so the API
  tries alias candidates (`New York` → `nyc`, `Los Angeles` → `la`) and reports
  the city that actually came back. The chip in the app shows the resolved city.
- Only the first page of results is in the HTML; there is no cursor to page
  through without replaying GraphQL, which this app deliberately avoids.
- An item page is ~2.6 MB and takes about a second; responses are cached in
  memory for three minutes.

## API

Everything is a read except `POST /api/message`, which only runs when you turn
on *Send from app*. Pass the session as `x-fb-cookie` (or `?cookie=`).

| endpoint                     | purpose                                  |
| ---------------------------- | ---------------------------------------- |
| `GET /api/health`            | liveness                                  |
| `GET /api/search?q=&city=&sort=` | listings for a city                   |
| `GET /api/item/:id`          | photos, description, seller for one listing |
| `GET /api/img?u=`            | image proxy with cookies                  |
| `GET /api/session`           | session probe (user id, resolved city)    |
| `POST /api/auth/start`       | email + password → `2FA` step             |
| `POST /api/auth/code`        | 2FA code → cookies                        |
| `POST /api/auth/import`      | cookie header → validated session         |
| `POST /api/message`          | send `{sellerId, listingId, text}` (opt-in) |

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
