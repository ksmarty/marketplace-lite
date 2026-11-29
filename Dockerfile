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
    CHROMIUM_PATH=/usr/bin/chromium \
    HOME=/home/app

# Chromium is only used for the email/password sign-in (Facebook needs a real
# browser for 2FA). Importing cookies by hand works without it.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY scripts ./scripts
COPY --from=build /app/dist ./dist

RUN useradd -u 10001 -d /home/app --create-home app && chown -R app:app /app /home/app

# Chromium needs a real, writable HOME: with HOME pointing at a directory that
# does not exist it dies at launch with "Target page, context or browser has
# been closed", which looks like a Playwright bug but is a missing home dir.
# Prove the browser starts as the runtime user at build time, not at sign-in.
RUN su app -s /bin/sh -c 'HOME=/home/app /usr/bin/chromium --headless --no-sandbox --disable-dev-shm-usage --disable-gpu --dump-dom about:blank > /dev/null'

USER app

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.mjs"]
