# Buddy (the bot) for Railway. Build from the repository's top folder:
#   docker build -f bot/Dockerfile .
# Its data files live on a Railway Volume mounted at /data (BUDDY_DATA_DIR), not in the image.
FROM node:22-bookworm-slim AS node

FROM python:3.13-slim-bookworm

# Node, for agent-browser (Buddy's browser driver).
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

# agent-browser, the same version tested on the laptop, plus Chrome and every Linux library
# it needs, all baked into the image so the first browse never waits for a download.
RUN npm install -g agent-browser@0.38.1 \
 && agent-browser install --with-deps \
 && rm -rf /var/lib/apt/lists/* /root/.npm

WORKDIR /app/bot
COPY bot/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY bot/ .

ENV BUDDY_DATA_DIR=/data \
    WORKER_HOST=:: \
    WORKER_PORT=8787 \
    BROWSER_HEADED=0 \
    PYTHONUNBUFFERED=1 \
    MCP_SETTINGS=/app/bot/mcp.production.json

# Proves the browser works before this image is ever used: opens a page headless and reads it.
RUN agent-browser --session build-check open "data:text/html,<h1>ready</h1>" \
 && agent-browser --session build-check get text h1 | grep -q ready \
 && agent-browser --session build-check close

CMD ["sh", "-c", "mkdir -p \"$BUDDY_DATA_DIR\" && exec python web_door.py"]
