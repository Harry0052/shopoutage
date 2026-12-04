# syntax=docker/dockerfile:1
# Base pinned by tag and digest (node:22-bookworm-slim, Node 22.23.5 when pinned).
FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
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
