// Start the sign-up:  npm run dev   (reads .env in this folder)
import { serve } from "@hono/node-server";
import { createSignUp } from "./app.js";
import { readConfig } from "./config.js";
import { vercelDns } from "./dns.js";
import { railwayHost } from "./hosts/railway.js";
import { logMailer, resendMailer } from "./mail.js";

const config = readConfig();
if (!config.railway) throw new Error("RAILWAY_TOKEN is missing. See .env.example.");
const dns = config.familyDomain && config.vercel ? vercelDns({ ...config.vercel, domain: config.familyDomain }) : undefined;
const host = railwayHost({ ...config.railway, familyDomain: config.familyDomain, dns });
const mailer = config.resendApiKey ? resendMailer({ apiKey: config.resendApiKey, from: config.mailFrom }) : logMailer();
if (!config.resendApiKey) console.log("RESEND_API_KEY isn't set: emails are printed here instead of sent.");

const signUp = await createSignUp(config, { host, mailer });
serve({ fetch: signUp.app.fetch, port: config.port }, () => console.log(`Family Buddy sign-up on ${config.publicUrl}`));
