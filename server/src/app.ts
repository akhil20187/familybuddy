// The app server: sign-in, invites, and each person's private chats with Buddy.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import pg from "pg";
import { ensureAdmin, hiddenEmail, makeAuth, migrateAuth, type Auth } from "./auth.js";
import { aiForScreen, AiSettingsError, saveAi, syncAi } from "./ai.js";
import { askBot, BotUnreachable, botGet, botPost, pollOutbox } from "./bot.js";
import type { Config } from "./config.js";
import { createTables, wipe } from "./db.js";
import { botThread, latestThread, listThreads, nameThreadIfNew, newThread, ownThread, type Thread } from "./threads.js";
import { claim, INVITE_GONE, isOpen, listInvites, makeInvite, tidyCode } from "./invites.js";

export const BOT_DOWN = "Buddy isn't answering right now. Your message is saved; try again in a minute.";
const MAX_TEXT = 4000;
const USERNAME = /^[a-z0-9_]{3,20}$/;

type Me = { id: string; name: string; username: string; role: string };

export type Server = {
  app: Hono;
  pool: pg.Pool;
  auth: Auth;
  pollOutbox: () => Promise<void>;
  close: () => Promise<void>;
};

export async function createServer(config: Config, opts: { wipe?: boolean } = {}): Promise<Server> {
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  const auth = makeAuth(pool, config);
  await migrateAuth(auth);
  await createTables(pool);
  if (opts.wipe) await wipe(pool);
  await ensureAdmin(auth, pool, config);

  const app = new Hono();
  app.use("/api/*", cors({ origin: [config.appOrigin, config.publicUrl], credentials: true }));
  // Refuse oversized requests before reading them: uploads up to about 10 MB, everything else 100 KB.
  const tooBig = (c: Context) => c.json({ error: "That's too big to send." }, 413);
  const UPLOADS = ["/api/calendar/read", "/api/timetable/read", "/api/papers"];
  for (const path of UPLOADS) app.use(path, bodyLimit({ maxSize: 10_500_000, onError: tooBig }));
  // Profile photos are small: the app shrinks them before sending.
  const isPhotoUpload = (path: string) => /^\/api\/photos\/[^/]+$/.test(path);
  app.use("/api/photos/:key", async (c, next) =>
    isPhotoUpload(c.req.path) ? bodyLimit({ maxSize: 2_500_000, onError: tooBig })(c, next) : next(),
  );
  app.use("/api/*", async (c, next) =>
    UPLOADS.includes(c.req.path) || isPhotoUpload(c.req.path) ? next() : bodyLimit({ maxSize: 100_000, onError: tooBig })(c, next),
  );

  // Nobody signs up by themselves; accounts come only from /api/join.
  app.all("/api/auth/sign-up/*", (c) => c.json({ error: "Ask the family's admin for an invite." }, 403));
  // Names and usernames are set when joining; changing them is not offered yet.
  app.all("/api/auth/update-user", (c) => c.json({ error: "Your name can't be changed here yet." }, 403));
  // People sign in by username only. The hidden-email route is closed, so it can't skip the limits below.
  app.all("/api/auth/sign-in/email", (c) => c.json({ error: "Sign in with your username." }, 403));

  // A second limit, on top of Better Auth's per-address one, so faking many addresses doesn't help
  // someone guess a password. Wrong tries are counted per username from one address (10), and per
  // username overall (30). The higher overall cap means a stranger can't easily lock someone out.
  const GUESS_WINDOW_MS = 15 * 60 * 1000;
  const MAX_FROM_ONE_ADDRESS = 10;
  const MAX_OVERALL = 30;
  const tries = new Map<string, number[]>();
  const recent = (key: string, now: number) => {
    const list = (tries.get(key) ?? []).filter((t) => now - t < GUESS_WINDOW_MS);
    tries.set(key, list);
    return list;
  };
  app.post("/api/auth/sign-in/username", async (c) => {
    const body = await c.req.raw.clone().json().catch(() => ({}));
    const who = String(body?.username ?? "").trim().toLowerCase();
    const address = (c.req.header("x-forwarded-for") ?? "").split(",")[0].trim();
    const now = Date.now();
    const overall = recent(JSON.stringify([who]), now);
    const fromHere = recent(JSON.stringify([who, address]), now);
    if (overall.length >= MAX_OVERALL || fromHere.length >= MAX_FROM_ONE_ADDRESS) {
      return c.json({ error: "Too many wrong tries. Wait 15 minutes and try again." }, 429);
    }
    // Counted before the password is checked, so tries sent all at once are all counted.
    overall.push(now);
    fromHere.push(now);
    const res = await auth.handler(c.req.raw);
    if (res.ok) {
      tries.delete(JSON.stringify([who, address]));
      const left = recent(JSON.stringify([who]), now);
      left.splice(left.indexOf(now), 1);
    }
    return res;
  });

  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

  async function whoIs(c: Context): Promise<Me | null> {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return null;
    const u = session.user as typeof session.user & { username: string; role: string };
    return { id: u.id, name: u.name, username: u.username, role: u.role };
  }

  app.get("/api/me", async (c) => {
    const me = await whoIs(c);
    return me ? c.json(me) : c.json({ error: "Please sign in." }, 401);
  });

  // ---- Invites ----
  app.post("/api/invites", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    if (me.role !== "admin") return c.json({ error: "Only the admin can make invites." }, 403);
    const { code, expiresAt } = await makeInvite(pool, me.id);
    return c.json({ code, link: `${config.appOrigin}/join/${code}`, expiresAt }, 201);
  });

  app.get("/api/invites", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    if (me.role !== "admin") return c.json({ error: "Only the admin can see invites." }, 403);
    return c.json(await listInvites(pool));
  });

  app.get("/api/join/:code", async (c) => c.json({ valid: await isOpen(pool, c.req.param("code")) }));

  app.post("/api/join", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const code = tidyCode(String(body.code ?? ""));
    const name = String(body.name ?? "").trim();
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    if (!name || name.length > 40) return c.json({ error: "Please type your name." }, 400);
    if (!USERNAME.test(username))
      return c.json({ error: "A username is 3 to 20 letters, numbers or _ (no spaces)." }, 400);
    if (password.length < 8) return c.json({ error: "The password needs at least 8 characters." }, 400);
    if (!(await isOpen(pool, code))) return c.json({ error: INVITE_GONE }, 410);
    const taken = await pool.query(`SELECT 1 FROM "user" WHERE username = $1`, [username]);
    if (taken.rowCount) return c.json({ error: "That username is taken" }, 409);

    let made;
    try {
      made = await auth.api.signUpEmail({
        body: { email: hiddenEmail(username), password, name, username },
        returnHeaders: true,
      });
    } catch {
      // Most often the name was taken a moment ago, or an old account still holds it.
      return c.json({ error: "That username is taken" }, 409);
    }
    const userId = made.response.user.id;
    const db = await pool.connect();
    try {
      if (!(await claim(db, code, userId))) {
        // Someone used the code a moment earlier. Undo the account just made.
        await db.query(`DELETE FROM "user" WHERE id = $1`, [userId]);
        return c.json({ error: INVITE_GONE }, 410);
      }
    } finally {
      db.release();
    }
    for (const cookie of made.headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
    return c.json({ me: { id: userId, name, username, role: "member" } }, 201);
  });

  // ---- Chats and messages ----
  // Each person has several chats ("threads") with Buddy. /api/messages still works, on the
  // chat they used last, for anything that hasn't moved to /api/chats yet.
  const asMessage = (r: any) => ({ id: r.id, sender: r.sender, text: r.text, createdAt: r.created_at });

  async function messagesOf(c: Context, thread: Thread | null) {
    if (!thread) return c.json([]);
    const before = Number(c.req.query("before") ?? 0) || 0;
    const { rows } = await pool.query(
      `SELECT * FROM (SELECT * FROM messages WHERE thread_id = $1 AND ($2 = 0 OR id < $2) ORDER BY id DESC LIMIT 100) t
       ORDER BY id`,
      [thread.id, before],
    );
    return c.json(rows.map(asMessage));
  }

  async function sendIn(c: Context, me: Me, thread: Thread) {
    const body = await c.req.json().catch(() => ({}));
    const text = String(body.text ?? "").trim();
    if (!text || text.length > MAX_TEXT) return c.json({ error: `A message is 1 to ${MAX_TEXT} characters.` }, 400);
    const saved = await pool.query(
      `INSERT INTO messages (user_id, thread_id, sender, text) VALUES ($1, $2, 'me', $3) RETURNING *`,
      [me.id, thread.id, text],
    );
    await nameThreadIfNew(pool, thread, text);
    const mine = asMessage(saved.rows[0]);
    let answer: { reply: string; outboxId: number | null };
    try {
      answer = await askBot(config, { chatId: `app:${me.id}`, name: me.name, userId: me.id, text, thread: botThread(thread) });
    } catch (problem) {
      // If Buddy answers later, the reply arrives through the outbox.
      if (problem instanceof BotUnreachable) return c.json({ mine, error: BOT_DOWN }, 502);
      throw problem;
    }
    if (!answer.reply) return c.json({ mine, reply: null }, 201);
    const saved2 = await pool.query(
      `INSERT INTO messages (user_id, thread_id, sender, text, outbox_id) VALUES ($1, $2, 'buddy', $3, $4)
       ON CONFLICT (outbox_id) DO NOTHING RETURNING *`,
      [me.id, thread.id, answer.reply, answer.outboxId],
    );
    // Already collected from the outbox a moment ago: use that copy.
    const row = saved2.rows[0] ?? (await pool.query(`SELECT * FROM messages WHERE outbox_id = $1`, [answer.outboxId])).rows[0];
    return c.json({ mine, reply: asMessage(row) }, 201);
  }

  app.get("/api/chats", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    return c.json(await listThreads(pool, me.id));
  });

  app.post("/api/chats", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await newThread(pool, me.id);
    return c.json({ id: t.id, title: t.title, createdAt: t.created_at, activeAt: t.created_at, last: null }, 201);
  });

  app.get("/api/chats/:id", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    return c.json({ id: t.id, title: t.title, createdAt: t.created_at });
  });

  app.get("/api/chats/:id/messages", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    return messagesOf(c, t);
  });

  app.post("/api/chats/:id/messages", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    return sendIn(c, me, t);
  });

  app.get("/api/messages", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    return messagesOf(c, await latestThread(pool, me.id, false));
  });

  app.post("/api/messages", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    return sendIn(c, me, (await latestThread(pool, me.id))!);
  });

  // ---- Lists (kept by Buddy; the server passes them through) ----
  const LISTS_DOWN = "Buddy isn't answering right now. Try again in a minute.";
  const listName = (c: Context) => c.req.param("name")!.trim().toLowerCase().slice(0, 60);

  app.get("/api/lists", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    try {
      const { lists } = await botGet<{ lists: { name: string; count: number }[] }>(config, "/lists");
      return c.json(lists);
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
  });

  app.get("/api/lists/:name", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    try {
      return c.json(await botGet(config, `/lists/${encodeURIComponent(listName(c))}`));
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
  });

  app.post("/api/lists/:name/items", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const text = String((await c.req.json().catch(() => ({}))).text ?? "").trim();
    if (!text || text.length > 200) return c.json({ error: "Type what to add (up to 200 characters)." }, 400);
    try {
      await botPost(config, `/lists/${encodeURIComponent(listName(c))}/add`, { items: [text], by: me.name });
      return c.json({ ok: true }, 201);
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
  });

  // Ticking keeps the item, marked bought (or done) by whoever ticked it; undo puts it back.
  async function listAction(c: Context, path: string, body: (me: Me) => unknown, needsItem: boolean) {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const given = await c.req.json().catch(() => ({}));
    const item = String(given?.item ?? "").trim();
    if (needsItem && !item) return c.json({ error: "Which item?" }, 400);
    try {
      await botPost(config, `/lists/${encodeURIComponent(listName(c))}/${path}`, { ...(body(me) as object), items: item ? [item] : [] });
      return c.json({ ok: true });
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
  }

  app.post("/api/lists/:name/done", (c) => listAction(c, "tick", (me) => ({ by: me.name }), true));
  app.post("/api/lists/:name/undo", (c) => listAction(c, "untick", () => ({}), true));
  app.post("/api/lists/:name/delete", (c) => listAction(c, "remove", () => ({}), true));

  app.post("/api/lists/:name/edit", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const given = await c.req.json().catch(() => ({}));
    const item = String(given?.item ?? "").trim();
    const text = String(given?.text ?? "").trim();
    if (!item || !text || text.length > 200) return c.json({ error: "Type what the item should say." }, 400);
    let res: Response;
    try {
      res = await fetch(`${config.botUrl}/lists/${encodeURIComponent(listName(c))}/edit`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
        body: JSON.stringify({ item, text }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
    if (res.status === 409) {
      const why = String(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That can't be changed.");
      return c.json({ error: why.charAt(0).toUpperCase() + why.slice(1) }, 409);
    }
    if (!res.ok) return c.json({ error: LISTS_DOWN }, 502);
    return c.json({ ok: true });
  });

  app.post("/api/lists/:name/archive-bought", (c) => listAction(c, "archive-done", () => ({}), false));
  app.post("/api/lists/:name/clear", (c) => listAction(c, "clear", () => ({}), false));
  app.post("/api/lists/:name/archive", async (c) => {
    const given = await c.req.raw.clone().json().catch(() => ({}));
    return listAction(c, given?.archived === false ? "unarchive" : "archive", () => ({}), false);
  });

  // ---- Family people (kids without accounts) and the calendar, kept by Buddy ----
  /** Pass a request to Buddy's door and hand back its answer, with its own wording for problems. */
  async function viaBot(c: Context, method: "GET" | "POST", path: string, body?: unknown, okStatus = 200, timeoutMs = 10_000) {
    let res: Response;
    try {
      res = await fetch(`${config.botUrl}${path}`, {
        method,
        headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
    const answer = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 404) return c.json({ error: "That couldn't be found. It may have been removed." }, 404);
    if ([400, 409, 422].includes(res.status)) {
      const why = String(answer.error ?? "That didn't work.");
      return c.json({ error: why.charAt(0).toUpperCase() + why.slice(1) }, res.status as 400 | 409 | 422);
    }
    if (!res.ok) return c.json({ error: LISTS_DOWN }, 502);
    return c.json(answer, okStatus as 200 | 201);
  }
  const signedIn = async (c: Context) => whoIs(c);
  const needSignIn = (c: Context) => c.json({ error: "Please sign in." }, 401);
  const safeId = (c: Context) => c.req.param("id")!.replace(/[^0-9a-zA-Z]/g, "").slice(0, 32);

  app.get("/api/people", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const res = await viaBot(c, "GET", "/people");
    if (res.status !== 200) return res;
    return c.json(((await res.json()) as { people: unknown[] }).people);
  });
  app.post("/api/people", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    return viaBot(c, "POST", "/people", { name: b.name, kind: b.kind ?? "kid", class_name: b.class_name ?? "" }, 201);
  });
  app.post("/api/people/:id/edit", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    return viaBot(c, "POST", `/people/${safeId(c)}/edit`, await c.req.json().catch(() => ({})));
  });
  app.post("/api/people/:id/remove", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const res = await viaBot(c, "POST", `/people/${safeId(c)}/remove`, {});
    if (res.status === 200) await pool.query(`DELETE FROM photos WHERE key = $1`, [`person:${safeId(c)}`]);
    return res;
  });

  // ---- Profile photos ----
  // Keys: "user:<account id>" or "person:<kid id>". The admin can change anyone's; others only their own.
  const PHOTO_KEY = /^(user|person):[A-Za-z0-9_-]{1,64}$/;
  const mayChangePhoto = (me: Me, key: string) => me.role === "admin" || key === `user:${me.id}`;
  /** What kind of picture the bytes really are (never trusting the name or claimed type). */
  function pictureType(bytes: Uint8Array) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
    return null;
  }

  app.get("/api/photos", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const { rows } = await pool.query(`SELECT key, updated_at FROM photos ORDER BY key`);
    return c.json(Object.fromEntries(rows.map((r) => [r.key, new Date(r.updated_at).getTime()])));
  });

  app.get("/api/photos/:key", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const { rows } = await pool.query(`SELECT mime, data FROM photos WHERE key = $1`, [c.req.param("key")]);
    if (!rows.length) return c.json({ error: "No photo." }, 404);
    return c.body(new Uint8Array(rows[0].data), 200, {
      "content-type": rows[0].mime,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=31536000",
    });
  });

  app.post("/api/photos/:key", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const key = c.req.param("key");
    if (!PHOTO_KEY.test(key)) return c.json({ error: "That isn't anyone in the family." }, 400);
    if (!mayChangePhoto(me, key)) return c.json({ error: "Only the admin can change someone else's photo." }, 403);
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const file = form.file;
    if (!(file instanceof File)) return c.json({ error: "Choose a photo first." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = pictureType(bytes);
    if (!mime) return c.json({ error: "That doesn't look like a photo. Try a JPG or PNG." }, 422);
    await pool.query(
      `INSERT INTO photos (key, mime, data, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (key) DO UPDATE SET mime = $2, data = $3, updated_at = now()`,
      [key, mime, Buffer.from(bytes)],
    );
    return c.json({ ok: true });
  });

  app.post("/api/photos/:key/remove", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const key = c.req.param("key");
    if (!PHOTO_KEY.test(key)) return c.json({ error: "That isn't anyone in the family." }, 400);
    if (!mayChangePhoto(me, key)) return c.json({ error: "Only the admin can change someone else's photo." }, 403);
    await pool.query(`DELETE FROM photos WHERE key = $1`, [key]);
    return c.json({ ok: true });
  });

  // ---- Family papers ----
  // Important files for the grown-ups (passports, insurance, car papers), kept on this server.
  const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : null);
  const tidy = (v: unknown, most: number) => String(v ?? "").split(/\s+/).filter(Boolean).join(" ").slice(0, most);

  app.get("/api/papers", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const { rows } = await pool.query(
      `SELECT id, title, person, to_char(expires, 'YYYY-MM-DD') AS expires, filename, mime, added_by, created_at
       FROM papers ORDER BY person, title`,
    );
    return c.json(
      rows.map((r) => ({
        id: r.id,
        title: r.title,
        person: r.person,
        expires: r.expires,
        filename: r.filename,
        kind: r.mime === "application/pdf" ? "pdf" : "photo",
        addedBy: r.added_by,
        addedAt: r.created_at,
      })),
    );
  });

  app.post("/api/papers", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const title = tidy(form.title, 80);
    if (!title) return c.json({ error: "Give the paper a name, like \"Aarav's passport\"." }, 422);
    const file = form.file;
    if (!(file instanceof File)) return c.json({ error: "Choose the file first." }, 400);
    if (file.size > 10_000_000) return c.json({ error: "That file is too big. The most is 10 MB." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-" ? "application/pdf" : pictureType(bytes);
    if (!mime) return c.json({ error: "Only PDFs and photos (JPG, PNG) can be saved." }, 422);
    const expires = form.expires ? isoDay(form.expires) : null;
    if (form.expires && !expires) return c.json({ error: "Pick the expiry date from the calendar." }, 422);
    const { rows } = await pool.query(
      `INSERT INTO papers (title, person, expires, filename, mime, data, added_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [title, tidy(form.person, 40), expires, tidy(file.name, 120) || "paper", mime, Buffer.from(bytes), me.name],
    );
    return c.json({ id: rows[0].id }, 201);
  });

  app.get("/api/papers/:id/file", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "No such paper." }, 404);
    const { rows } = await pool.query(`SELECT filename, mime, data FROM papers WHERE id = $1`, [id]);
    if (!rows.length) return c.json({ error: "No such paper." }, 404);
    const safeName = String(rows[0].filename).replace(/[^\w.\- ]/g, "_");
    return c.body(new Uint8Array(rows[0].data), 200, {
      "content-type": rows[0].mime,
      "content-disposition": `inline; filename="${safeName}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    });
  });

  app.post("/api/papers/:id/edit", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "No such paper." }, 404);
    const b = await c.req.json().catch(() => ({}));
    const sets: string[] = [];
    const values: unknown[] = [];
    if ("title" in b) {
      const title = tidy(b.title, 80);
      if (!title) return c.json({ error: "Give the paper a name." }, 422);
      values.push(title);
      sets.push(`title = $${values.length}`);
    }
    if ("person" in b) {
      values.push(tidy(b.person, 40));
      sets.push(`person = $${values.length}`);
    }
    if ("expires" in b) {
      const expires = b.expires ? isoDay(b.expires) : null;
      if (b.expires && !expires) return c.json({ error: "Pick the expiry date from the calendar." }, 422);
      values.push(expires);
      sets.push(`expires = $${values.length}`);
    }
    if (!sets.length) return c.json({ ok: true });
    values.push(id);
    const { rowCount } = await pool.query(`UPDATE papers SET ${sets.join(", ")} WHERE id = $${values.length}`, values);
    return rowCount ? c.json({ ok: true }) : c.json({ error: "No such paper." }, 404);
  });

  app.post("/api/papers/:id/remove", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "No such paper." }, 404);
    const { rowCount } = await pool.query(`DELETE FROM papers WHERE id = $1`, [id]);
    return rowCount ? c.json({ ok: true }) : c.json({ error: "No such paper." }, 404);
  });

  app.get("/api/calendar", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const q = new URLSearchParams({ from: c.req.query("from") ?? "", to: c.req.query("to") ?? "" });
    const res = await viaBot(c, "GET", `/calendar?${q}`);
    if (res.status !== 200) return res;
    return c.json(((await res.json()) as { events: unknown[] }).events);
  });
  app.post("/api/calendar", async (c) => {
    const me = await signedIn(c);
    if (!me) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    return viaBot(c, "POST", "/calendar/add", { event: b.event ?? {}, by: me.name, by_chat: `app:${me.id}`, source: "app" }, 201);
  });
  app.post("/api/calendar/add-many", async (c) => {
    const me = await signedIn(c);
    if (!me) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    const events = Array.isArray(b.events) ? b.events.slice(0, 200) : [];
    let added = 0;
    let already = 0;
    for (const event of events) {
      const res = await viaBot(c, "POST", "/calendar/add", { event, by: me.name, by_chat: `app:${me.id}`, source: "upload" });
      if (res.status !== 200) return res;
      const body = (await res.clone().json().catch(() => ({}))) as { duplicate?: boolean };
      if (body.duplicate) already++;
      else added++;
    }
    return c.json({ added, already }, 201);
  });
  app.post("/api/calendar/read", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const file = form["file"];
    if (!(file instanceof File)) return c.json({ error: "Choose a PDF or a photo to upload." }, 400);
    if (file.size > 10_000_000) return c.json({ error: "That file is too big. The most is 10 MB." }, 400);
    let who: string[] = [];
    try {
      who = JSON.parse(String(form["who"] ?? "[]"));
    } catch {
      who = [];
    }
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    const today = new Date().toISOString().slice(0, 10);
    // Reading can take a while on a small local model.
    return viaBot(c, "POST", "/calendar/read", { data, kind: file.type, filename: file.name, who, today }, 200, 240_000);
  });
  // ---- Kids' school timetables ----
  const personName = (c: Context) => encodeURIComponent(c.req.param("name")!.trim().slice(0, 40));
  app.get("/api/timetable/:name", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    // The week, plus when it was saved and from which file.
    return viaBot(c, "GET", `/timetable/${personName(c)}`);
  });
  app.post("/api/timetable/read", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const file = form["file"];
    if (!(file instanceof File)) return c.json({ error: "Choose a PDF or a photo of the timetable." }, 400);
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    return viaBot(c, "POST", "/timetable/read", { data, kind: file.type, filename: file.name }, 200, 240_000);
  });
  app.post("/api/timetable/:name", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    return viaBot(c, "POST", `/timetable/${personName(c)}`, { week: b.week ?? {}, source: String(b.source ?? "").slice(0, 120) });
  });

  app.get("/api/calendar/:id", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const res = await viaBot(c, "GET", `/calendar/${safeId(c)}`);
    if (res.status !== 200) return res;
    return c.json(((await res.json()) as { event: unknown }).event);
  });

  app.post("/api/calendar/:id/edit", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    return viaBot(c, "POST", `/calendar/${safeId(c)}/edit`, { changes: b.changes ?? {} });
  });
  app.post("/api/calendar/:id/remove", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    return viaBot(c, "POST", `/calendar/${safeId(c)}/remove`, {});
  });

  // ---- Me ----
  app.get("/api/family", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const { rows } = await pool.query(`SELECT id, name, username, role, "createdAt" FROM "user" ORDER BY "createdAt"`);
    return c.json(rows.map((r) => ({ id: r.id, name: r.name, username: r.username, role: r.role, joinedAt: r.createdAt })));
  });

  app.get("/api/notes", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    try {
      return c.json(await botGet(config, "/notes"));
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
  });

  app.get("/api/ai", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    if (me.role !== "admin") return c.json({ error: "Only the admin can see this." }, 403);
    return c.json(await aiForScreen(pool, config));
  });

  app.put("/api/ai", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    if (me.role !== "admin") return c.json({ error: "Only the admin can change this." }, 403);
    try {
      await saveAi(pool, config, await c.req.json().catch(() => ({})));
    } catch (problem) {
      if (problem instanceof AiSettingsError) return c.json({ error: problem.message }, problem.status);
      throw problem;
    }
    return c.json(await aiForScreen(pool, config));
  });

  // ---- The web app's screens ----
  const dist = config.appDist ? path.resolve(config.appDist) : undefined;
  if (dist && existsSync(path.join(dist, "index.html"))) {
    const root = path.relative(process.cwd(), dist);
    app.use("/*", serveStatic({ root }));
    // Any other address is a screen inside the app (like /join/ABCD-EFGH).
    const index = readFileSync(path.join(dist, "index.html"), "utf8");
    app.get("*", (c) => (c.req.path.startsWith("/api/") ? c.notFound() : c.html(index)));
  }

  return {
    app,
    pool,
    auth,
    // Every few seconds: collect Buddy's outbox, and make sure Buddy knows the AI choice.
    pollOutbox: async () => {
      await syncAi(pool, config).catch(() => {});
      await pollOutbox(pool, config);
    },
    close: () => pool.end(),
  };
}
