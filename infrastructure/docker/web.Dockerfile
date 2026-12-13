# VGTrade web – build from the repository root. NEXT_PUBLIC_* values are compiled into the browser
# bundle, so one image belongs to one environment. They are public configuration, not secrets.
FROM node:24-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY apps/web/package.json apps/web/
COPY packages/types/package.json packages/types/
COPY packages/shared-utils/package.json packages/shared-utils/
RUN pnpm install --frozen-lockfile --filter "@vgtrade/web..." --filter vgtrade-platform
COPY packages/types packages/types
COPY packages/shared-utils packages/shared-utils
COPY apps/web apps/web
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_APP_MODE=TRAINING
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ARG NEXT_PUBLIC_FIREBASE_APP_ID
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false
# a web image without its API address would silently talk to localhost
RUN test -n "$NEXT_PUBLIC_API_BASE_URL" && test -n "$NEXT_PUBLIC_FIREBASE_PROJECT_ID" && test -n "$NEXT_PUBLIC_FIREBASE_API_KEY"
RUN export NEXT_PUBLIC_API_BASE_URL NEXT_PUBLIC_APP_MODE NEXT_PUBLIC_FIREBASE_PROJECT_ID \
      NEXT_PUBLIC_FIREBASE_API_KEY NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN \
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET NEXT_PUBLIC_FIREBASE_APP_ID \
  && pnpm turbo run build --filter=@vgtrade/web --env-mode=loose \
  && mkdir -p apps/web/public

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=8080 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 8080
CMD ["node", "apps/web/server.js"]
