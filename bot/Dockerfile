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
# (Its installer adds Chrome's libraries with "sudo apt-get", so sudo has to be there.)
RUN apt-get update \
 && apt-get install -y --no-install-recommends sudo ca-certificates tzdata \
 && npm install -g agent-browser@0.38.1 \
 && agent-browser install --with-deps \
 && rm -rf /var/lib/apt/lists/* /root/.npm

# Buddy and its Chrome run as an ordinary user, not root, so a page that broke out of Chrome
# couldn't take over the container. Chrome is installed for that user too.
RUN useradd --create-home --uid 10001 buddy
USER buddy
RUN agent-browser install
USER root

WORKDIR /app/bot
COPY bot/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY bot/ .

ENV BUDDY_DATA_DIR=/data \
    WORKER_HOST=:: \
    WORKER_PORT=8787 \
    BROWSER_HEADED=0 \
    PYTHONUNBUFFERED=1 \
    MCP_SETTINGS=/app/bot/mcp.production.json \
    AGENT_BROWSER_ARGS=--no-sandbox
# About --no-sandbox (agreed with the family): Chrome's own sandbox needs Linux "user namespaces",
# which Railway's containers don't allow, so it can't run here at all (as root, Chrome turns it
# off by itself). What protects the family instead: Buddy and Chrome run as the ordinary user
# "buddy", not root; the browser only visits public sites (browser.py refuses home-network
# addresses); and a signed-in session is closed before anyone else uses the browser.

# Proves the browser works, as Buddy's own user, before this image is ever used: opens a page
# headless and reads it. If it can't, the build stops here.
USER buddy
RUN agent-browser --session build-check open "data:text/html,<h1>ready</h1>" \
 && agent-browser --session build-check get text h1 | grep -q ready \
 && agent-browser --session build-check close
USER root

# Railway mounts the disk as root: hand it to Buddy's user, then drop to that user for good.
CMD ["sh", "-c", "mkdir -p \"$BUDDY_DATA_DIR\" && chown -R buddy:buddy \"$BUDDY_DATA_DIR\" && exec setpriv --reuid=buddy --regid=buddy --init-groups env HOME=/home/buddy python web_door.py"]
