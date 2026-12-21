// The hosted sign-up: a family asks, we approve by hand, and their own Family Buddy is made for
// them on the host (Railway for the pilot). Their admin gets an email with a one-time sign-in link.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import pg from "pg";
import type { Config } from "./config.js";
import { checkAddress } from "./address.js";
import { createTables, getFamily, updateFamily, type Family } from "./db.js";
import type { Host } from "./hosts/types.js";
import { declinedEmail, newLinkEmail, readyEmail, type Mailer } from "./mail.js";
import { COOKIE, fetchStats, newSession, rightPassword, validSession, wrongTries, type FamilyStats } from "./operator.js";
import { operatorPage, operatorSignInPage, signUpPage, thanksPage } from "./pages.js";

export type SignUp = {
  app: Hono;
  pool: pg.Pool;
  /** Builds under way, so the checks can wait for them. */
  building: Set<Promise<void>>;
  close: () => Promise<void>;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNUPS_PER_HOUR = 5;

/** Does the family's Family Buddy answer, with the sign-in link still unused? */
export async function setupLinkWorks(url: string, code: string) {
  const res = await fetch(`${url}/api/setup/${code}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return false;
  const body = (await res.json().catch(() => ({}))) as { valid?: boolean };
  return body.valid === true;
}

export async function createSignUp(
  config: Config,
  deps: {
    host: Host;
    mailer: Mailer;
    ready?: (url: string, code: string) => Promise<boolean>;
    stats?: (url: string, code: string) => Promise<FamilyStats | null>;
  },
): Promise<SignUp> {
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  await createTables(pool);
  const ready = deps.ready ?? setupLinkWorks;
  const building = new Set<Promise<void>>();
  const app = new Hono();
  app.use("*", bodyLimit({ maxSize: 20_000, onError: (c) => c.text("That's too much to send.", 413) }));

  // ---- The form families fill in ----
  const domain = config.familyDomain;
  // The website (public/landing.html), whose buttons go to the sign-up form.
  const landingFile = new URL("../public/landing.html", import.meta.url);
  const landing = existsSync(landingFile) ? readFileSync(landingFile, "utf8") : null;
  app.get("/", (c) => (landing ? c.html(landing) : c.redirect("/signup")));
  app.get("/signup", (c) => c.html(signUpPage(domain)));

  // The form asks while the family types: is this address free?
  app.get("/check-address", async (c) => c.json(await checkAddress(pool, c.req.query("name") ?? "", domain)));

  const tries = new Map<string, number[]>();
  app.post("/signup", async (c) => {
    const form = await c.req.parseBody();
    const email = String(form.email ?? "").trim().toLowerCase();
    const family = String(form.family ?? "").trim().replace(/\s+/g, " ");
    const note = String(form.note ?? "").trim().slice(0, 1000);
    const address = String(form.address ?? "");
    const typed = { email, family, note, address };
    const again = (error: string, status: 400 | 409 | 429) => c.html(signUpPage(domain, error, typed), status);
    // Filled in only by robots.
    if (String(form.website ?? "")) return c.html(thanksPage());
    if (!EMAIL.test(email) || email.length > 200) return again("Please type your email address.", 400);
    if (!family || family.length > 60) return again("Please type your family's name.", 400);
    const from = (c.req.header("x-forwarded-for") ?? "").split(",")[0].trim();
    const now = Date.now();
    const recent = (tries.get(from) ?? []).filter((t) => now - t < 60 * 60_000);
    if (recent.length >= SIGNUPS_PER_HOUR) return again("Too many sign-ups from here. Try again in an hour.", 429);
    // Already asked (and not declined or removed): nothing new to do.
    const open = await pool.query(
      `SELECT 1 FROM families WHERE lower(email) = $1 AND status NOT IN ('declined', 'removed')`,
      [email],
    );
    if (!open.rowCount) {
      const picked = await checkAddress(pool, address, domain);
      if (!picked.ok) return again(`${picked.name ? `"${picked.name}": ` : ""}${picked.why}`, 409);
      try {
        await pool.query(`INSERT INTO families (email, family_name, note, slug) VALUES ($1, $2, $3, $4)`, [email, family, note, picked.name]);
      } catch (problem) {
        // Another family picked the same address a moment ago.
        if ((problem as { code?: string }).code === "23505") return again(`"${picked.name}": Another family just took that one. Try another.`, 409);
        throw problem;
      }
      tries.set(from, [...recent, now]);
      if (config.operatorEmail) {
        await deps.mailer
          .send({
            to: config.operatorEmail,
            subject: `New Family Buddy sign-up: ${family}`,
            text: `${family} (${email}) asked for a Family Buddy.\n\n${note ? `They wrote: ${note}\n\n` : ""}Approve it at ${config.publicUrl}/admin`,
          })
          .catch((problem) => console.error("Couldn't email the operator:", problem));
      }
    }
    return c.html(thanksPage());
  });

  // ---- The operator page: approve, decline, remove ----
  const secure = config.publicUrl.startsWith("https://");
  const operatorTries = wrongTries();
  const signedIn = (c: Context) => validSession(config.operatorPassword, getCookie(c, COOKIE));
  const sameSite = (c: Context) => (c.req.header("origin") ?? c.req.header("referer") ?? "").startsWith(config.publicUrl);

  app.get("/admin/sign-in", (c) => (signedIn(c) ? c.redirect("/admin/", 303) : c.html(operatorSignInPage())));
  app.post("/admin/sign-in", async (c) => {
    if (!sameSite(c)) return c.text("Sign in from the sign-in page.", 403);
    const from = (c.req.header("x-forwarded-for") ?? "").split(",")[0].trim() || "here";
    if (operatorTries.blocked(from)) return c.html(operatorSignInPage("Too many wrong tries. Wait 15 minutes."), 429);
    const form = await c.req.parseBody();
    if (!rightPassword(String(form.password ?? ""), config.operatorPassword)) {
      operatorTries.add(from);
      return c.html(operatorSignInPage("That's not the operator password."), 401);
    }
    const session = newSession(config.operatorPassword);
    setCookie(c, COOKIE, session.value, { path: "/admin", httpOnly: true, secure, sameSite: "Strict", maxAge: session.maxAge });
    return c.redirect("/admin/", 303);
  });
  app.post("/admin/sign-out", (c) => {
    deleteCookie(c, COOKIE, { path: "/admin", secure });
    return c.redirect("/admin/sign-in", 303);
  });

  app.use("/admin/*", async (c, next) => {
    if (c.req.path === "/admin/sign-in" || c.req.path === "/admin/sign-out") return next();
    if (!signedIn(c)) return c.req.method === "GET" ? c.redirect("/admin/sign-in", 303) : c.text("Please sign in again.", 401);
    // The browser sends the cookie by itself, so only accept changes made from this page.
    if (c.req.method === "POST" && !sameSite(c)) return c.text("Changes can only be made from the sign-ups page.", 403);
    await next();
  });

  // Each family's counts (people, last active), asked for at most every 5 minutes.
  const askStats = deps.stats ?? fetchStats;
  const statsCache = new Map<number, { at: number; stats: FamilyStats | null }>();
  async function statsFor(f: Family) {
    const code = f.setup_link?.split("/setup/")[1];
    if (f.status !== "ready" || !f.url || !code) return null;
    const cached = statsCache.get(f.id);
    if (cached && cached.at > Date.now() - 5 * 60_000) return cached.stats;
    const stats = await askStats(f.url, code);
    statsCache.set(f.id, { at: Date.now(), stats });
    return stats;
  }

  app.get("/admin", (c) => c.redirect("/admin/"));
  app.get("/admin/", async (c) => {
    const { rows } = await pool.query(`SELECT * FROM families ORDER BY created_at DESC LIMIT 500`);
    const stats = new Map(await Promise.all(rows.map(async (f: Family) => [f.id, await statsFor(f)] as const)));
    return c.html(operatorPage(rows, deps.host.name, stats));
  });

  const withFamily = (work: (f: Family, c: Context) => Promise<Response | void>) => async (c: Context) => {
    const f = await getFamily(pool, Number(c.req.param("id")));
    if (!f) return c.text("No such sign-up.", 404);
    return (await work(f, c)) ?? c.redirect("/admin/", 303);
  };

  app.post(
    "/admin/families/:id/approve",
    withFamily(async (f, c) => {
      if (f.status !== "waiting" && f.status !== "failed") return c.text(`It's ${f.status} already.`, 409);
      await updateFamily(pool, f.id, { status: "building", error: null });
      const job = build(f).finally(() => building.delete(job));
      building.add(job);
    }),
  );

  app.post(
    "/admin/families/:id/decline",
    withFamily(async (f, c) => {
      if (f.status !== "waiting") return c.text(`It's ${f.status} already.`, 409);
      await updateFamily(pool, f.id, { status: "declined" });
      await deps.mailer.send(declinedEmail(f.email)).catch((problem) => console.error("Couldn't send the email:", problem));
    }),
  );

  app.post(
    "/admin/families/:id/resend",
    withFamily(async (f, c) => {
      if (f.status !== "ready" || !f.setup_link || !f.url) return c.text("There's no Family Buddy to send.", 409);
      try {
        await deps.mailer.send(readyEmail(f.email, f.family_name, f.setup_link, f.url));
        await updateFamily(pool, f.id, { error: null });
      } catch (problem) {
        await updateFamily(pool, f.id, { error: `Couldn't send the email: ${(problem as Error).message}` });
      }
    }),
  );

  app.post(
    "/admin/families/:id/new-link",
    withFamily(async (f, c) => {
      if (f.status !== "ready" || !f.ref || !f.url) return c.text("There's no Family Buddy to send a link for.", 409);
      await updateFamily(pool, f.id, { error: "Making a new sign-in link… (takes a minute or two)" });
      const job = newLink(f).finally(() => building.delete(job));
      building.add(job);
    }),
  );

  app.post(
    "/admin/families/:id/remove",
    withFamily(async (f, c) => {
      if (f.status === "building") return c.text("Wait until it's made, then remove it.", 409);
      if (!f.ref) return c.text("There's nothing to remove.", 409);
      try {
        await deps.host.remove(f.ref, f.slug);
        await updateFamily(pool, f.id, { status: "removed", ref: null, setup_link: null, error: null });
      } catch (problem) {
        await updateFamily(pool, f.id, { error: `Couldn't remove it: ${(problem as Error).message}` });
      }
    }),
  );

  /** Make the family's Family Buddy, then email their admin the one-time sign-in link. */
  async function build(f: Family) {
    try {
      // A half-made one from an earlier try goes first.
      if (f.ref) {
        await deps.host.remove(f.ref, f.slug);
        await updateFamily(pool, f.id, { ref: null });
      }
      const code = randomBytes(32).toString("hex");
      const made = await deps.host.create(
        { slug: f.slug, familyName: f.family_name, serverSettings: { ADMIN_SETUP_CODE: code, FAMILY_NAME: f.family_name } },
        (ref) => updateFamily(pool, f.id, { ref }),
        (url) => ready(url, code),
      );
      const link = `${made.url}/setup/${code}`;
      await updateFamily(pool, f.id, { status: "ready", ref: made.ref, url: made.url, setup_link: link });
      try {
        await deps.mailer.send(readyEmail(f.email, f.family_name, link, made.url));
      } catch (problem) {
        await updateFamily(pool, f.id, { error: `It's ready, but the email didn't send: ${(problem as Error).message}` });
      }
    } catch (problem) {
      console.error(`Couldn't make ${f.slug}:`, problem);
      await updateFamily(pool, f.id, { status: "failed", error: (problem as Error).message || "Something went wrong." });
    }
  }

  /** The family's admin forgot their password: give their server a new code and email the new link. */
  async function newLink(f: Family) {
    try {
      const code = randomBytes(32).toString("hex");
      await deps.host.changeServerSetting(f.ref!, f.url!, "ADMIN_SETUP_CODE", code, (url) => ready(url, code));
      const link = `${f.url}/setup/${code}`;
      await updateFamily(pool, f.id, { setup_link: link, error: null });
      statsCache.delete(f.id);
      try {
        await deps.mailer.send(newLinkEmail(f.email, link, f.url!));
      } catch (problem) {
        await updateFamily(pool, f.id, { error: `The new link works, but the email didn't send: ${(problem as Error).message}` });
      }
    } catch (problem) {
      console.error(`Couldn't make a new link for ${f.slug}:`, problem);
      await updateFamily(pool, f.id, { error: `Couldn't make a new sign-in link: ${(problem as Error).message}` });
    }
  }

  return {
    app,
    pool,
    building,
    close: async () => {
      await Promise.all([...building]);
      await pool.end();
    },
  };
}
