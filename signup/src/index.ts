// Start the sign-up:  npm run dev   (reads .env in this folder)
import { serve } from "@hono/node-server";
import { createSignUp } from "./app.js";
import { readConfig } from "./config.js";
import { vercelDns } from "./dns.js";
import { notConnectedHost } from "./hosts/not-connected.js";
import { railwayHost } from "./hosts/railway.js";
import { logMailer, resendMailer } from "./mail.js";

const config = readConfig();
const dns = config.familyDomain && config.vercel ? vercelDns({ ...config.vercel, domain: config.familyDomain }) : undefined;
const host = config.railway ? railwayHost({ ...config.railway, familyDomain: config.familyDomain, dns }) : notConnectedHost();
if (!config.railway) console.log("RAILWAY_TOKEN isn't set: sign-ups are collected, but families can't be made yet.");
const mailer = config.resendApiKey ? resendMailer({ apiKey: config.resendApiKey, from: config.mailFrom }) : logMailer();
if (!config.resendApiKey) console.log("RESEND_API_KEY isn't set: emails are printed here instead of sent.");

const signUp = await createSignUp(config, { host, mailer });
serve({ fetch: signUp.app.fetch, port: config.port }, () => console.log(`Family Buddy sign-up on ${config.publicUrl}`));
