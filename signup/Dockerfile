# The hosted sign-up. Build from the repository's top folder:
#   docker build -f signup/Dockerfile .
FROM node:22-bookworm-slim
WORKDIR /src/signup
COPY signup/package.json signup/package-lock.json ./
RUN npm ci --omit=dev && rm -rf /root/.npm
COPY signup/src ./src
COPY signup/public ./public
ENV NODE_ENV=production
# Settings come from Railway, not a .env file.
CMD ["npx", "tsx", "src/index.ts"]
