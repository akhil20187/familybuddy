# The app server (and the web app it serves) for Railway. Build from the repository's top folder:
#   docker build -f server/Dockerfile .
FROM node:22-bookworm-slim AS web
WORKDIR /src/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app/ ./
# The web app talks to the server it's served from, so no address is baked in.
RUN npx expo export -p web

FROM node:22-bookworm-slim
WORKDIR /src/server
COPY server/package.json server/package-lock.json ./
RUN npm ci && rm -rf /root/.npm
COPY server/ ./
COPY --from=web /src/app/dist /src/app/dist
ENV APP_DIST=/src/app/dist NODE_ENV=production
# Settings come from Railway, not a .env file.
CMD ["npx", "tsx", "src/index.ts"]
