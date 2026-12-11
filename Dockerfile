# syntax=docker/dockerfile:1
# Base pinned by tag and digest (node:22-bookworm-slim, Node 22.23.5 when pinned).
FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --chown=node:node fixtures ./fixtures
RUN mkdir /out && chown node:node /out
USER node
VOLUME ["/out"]
ENTRYPOINT ["node", "dist/cli.js"]
CMD ["run", "fixtures/scenarios/baseline.json", "--out", "/out/baseline"]
