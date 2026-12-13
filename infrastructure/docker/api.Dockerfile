# VGTrade API – build from the repository root:  docker build -f infrastructure/docker/api.Dockerfile .
FROM node:24-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY apps/api/package.json apps/api/
COPY packages/types/package.json packages/types/
COPY packages/permissions/package.json packages/permissions/
COPY packages/shared-utils/package.json packages/shared-utils/
COPY packages/validation/package.json packages/validation/
RUN pnpm install --frozen-lockfile --filter "@vgtrade/api..." --filter vgtrade-platform
COPY packages packages
COPY apps/api apps/api
RUN pnpm turbo run build --filter=@vgtrade/api \
  && pnpm --filter @vgtrade/api deploy --prod --legacy /out \
  && rm -rf /out/src /out/test

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist/main.js"]
