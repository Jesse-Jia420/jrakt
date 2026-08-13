# syntax=docker/dockerfile:1

FROM node:20-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM node:20-bookworm-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time Prisma client (sqlite schema is fine for generate; runtime entrypoint
# re-generates against the live DATABASE_URL / provider).
ENV NEXT_TELEMETRY_DISABLED=1
ENV DATABASE_URL="file:./prisma/dev.db"
RUN npx prisma generate && npm run build

FROM node:20-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Playwright's chromium needs these system libraries at runtime when the
# netflix-sync worker is enabled. They're harmless on the Next.js container.
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl ca-certificates \
    fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 libcairo2 libcups2 \
    libdbus-1-3 libexpat1 libfontconfig1 libgbm1 libgcc-s1 libglib2.0-0 libgtk-3-0 \
    libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 libstdc++6 libx11-6 \
    libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 libxdamage1 libxext6 libxfixes3 \
    libxi6 libxrandr2 libxrender1 libxss1 libxtst6 xdg-utils \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/package-lock.json ./package-lock.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/next.config.mjs ./next.config.mjs
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# Workers (`cron` / `jellyfin-sync` / …) import from `src/` via relative and
# `@/` paths — standalone tracing alone does not include enough of the tree.
COPY --from=builder --chown=nextjs:nodejs /app/src ./src
COPY --from=builder /app/worker ./worker
COPY docker/entrypoint.sh /entrypoint.sh
# Image ships for Postgres; local sqlite schema is rewritten once at build.
RUN sed -i 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma \
  && chmod +x /entrypoint.sh \
  && chown -R nextjs:nodejs /app/prisma \
  && chown -R nextjs:nodejs /app/worker \
  && chown -R nextjs:nodejs /app/src

# Download Playwright's chromium browser once at build time. Skippable via
# build arg `PLAYWRIGHT_SKIP_BROWSERS=1` if you're not using the netflix-sync
# profile. The browser lives at /root/.cache/ms-playwright so we copy it to
# the nextjs user's cache dir.
ARG PLAYWRIGHT_SKIP_BROWSERS=0
RUN if [ "$PLAYWRIGHT_SKIP_BROWSERS" != "1" ]; then \
      npx --yes playwright@1.62.1 install --with-deps chromium ; \
      mkdir -p /home/nextjs/.cache && cp -r /root/.cache/ms-playwright /home/nextjs/.cache/ \
        && chown -R nextjs:nodejs /home/nextjs/.cache ; \
    fi
ENV PLAYWRIGHT_BROWSERS_PATH=/home/nextjs/.cache/ms-playwright

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENTRYPOINT ["/entrypoint.sh"]
