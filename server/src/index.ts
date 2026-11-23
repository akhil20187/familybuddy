// Start the app server:  npm run dev   (reads .env in this folder)
import { serve } from "@hono/node-server";
import { createServer } from "./app.js";
import { readConfig } from "./config.js";

const config = readConfig();
const server = await createServer(config);

serve({ fetch: server.app.fetch, port: config.port }, () => {
  console.log(`Family app server on ${config.publicUrl}`);
});

// Every 15 seconds, collect reminders the bot left for app chats.
setInterval(() => {
  server.pollOutbox().catch(() => {
    // The bot is not running right now; try again next time.
  });
}, 15_000);
