# Build the PWA, then run it as one small process that also serves the API.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8787 \
    HOME=/home/app \
    PLAYWRIGHT_BROWSERS_PATH=/opt/pw

# One browser, one service. It is used for the email/password sign-in (Facebook
# needs a real browser for 2FA), for reading a Messenger thread, and as the
# fallback used to read Marketplace pages when a plain fetch is challenged.
#
# This is Playwright's own chromium headless shell rather than Debian's
# `chromium` package: the distro package drags in GTK, every font set and a
# pile of libraries the headless build never opens, which took the image to
# ~970 MB. The headless shell plus the libraries below lands around half that.
# server/browser.mjs finds it under PLAYWRIGHT_BROWSERS_PATH on its own.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates fonts-liberation \
      libasound2 libatk-bridge2.0-0 libatk1.0-0 libatspi2.0-0 libcairo2 \
      libcups2 libcurl4 libdbus-1-3 libexpat1 libgbm1 libglib2.0-0 \
      libnspr4 libnss3 libpango-1.0-0 libudev1 libvulkan1 libx11-6 libxcb1 \
      libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# --only-shell downloads the headless build only (no full Chromium, no
# Firefox/WebKit). The extra locales are dead weight in a container.
RUN npx playwright-core install --only-shell chromium \
 && rm -rf "$PLAYWRIGHT_BROWSERS_PATH"/ffmpeg-* \
 && find "$PLAYWRIGHT_BROWSERS_PATH" -path "*/locales/*" -type f \
      ! -name "en-US.pak" ! -name "en-GB.pak" -delete \
 && chmod -R a+rX "$PLAYWRIGHT_BROWSERS_PATH"

COPY server ./server
COPY scripts ./scripts
COPY --from=build /app/dist ./dist

RUN useradd -u 10001 -d /home/app --create-home app && chown -R app:app /app /home/app

# Chromium needs a real, writable HOME: with HOME pointing at a directory that
# does not exist it dies at launch with "Target page, context or browser has
# been closed", which looks like a Playwright bug but is a missing home dir.
# Prove the browser starts as the runtime user at build time, not at sign-in.
RUN su app -s /bin/sh -c 'HOME=/home/app node scripts/browser-smoke.mjs'

USER app

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.mjs"]
