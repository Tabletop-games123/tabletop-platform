FROM node:22-slim AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/games/codenames/package.json packages/games/codenames/
COPY packages/games/hat/package.json packages/games/hat/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps

RUN pnpm build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/games/codenames/package.json packages/games/codenames/
COPY packages/games/hat/package.json packages/games/hat/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN pnpm install --prod --frozen-lockfile

COPY --from=builder /app/packages/games/codenames/dist ./packages/games/codenames/dist
COPY --from=builder /app/packages/games/hat/dist ./packages/games/hat/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/data/dictionaries/academic-ru-index.tsv ./apps/api/data/dictionaries/academic-ru-index.tsv
COPY --from=builder /app/apps/web/dist ./apps/web/dist

ENV HOST=0.0.0.0
ENV API_PORT=3001
ENV WEB_DIST=/app/apps/web/dist
EXPOSE 3001

CMD ["node", "apps/api/dist/index.js"]
