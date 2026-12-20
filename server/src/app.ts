// The app server: sign-in, invites, and each person's private chats with Buddy.
import { papersChanged, syncPapers, warnAboutPapers } from "./papers.js";
import { FILE_COLUMNS, FILE_JOINS, fileHeaders, fileKind, fileOfMessage, MAX_FILE_BYTES, safeFileName } from "./chatFiles.js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createHash, randomBytes } from "node:crypto";
import { cors } from "hono/cors";
import pg from "pg";
import { ensureAdmin, hiddenEmail, makeAuth, migrateAuth, setPassword, type Auth } from "./auth.js";
import { aiForScreen, AiSettingsError, saveAi, syncAi, voiceKey } from "./ai.js";
import { addLogin, changeLogin, LoginError, loginsForScreen, pushLogins, removeLogin, syncLogins } from "./logins.js";
import { askBot, BotUnreachable, botGet, botPost, outboxIdle, pollOutbox, syncAccounts, syncClock } from "./bot.js";
import { BackupError, eraseEverything, importBackup, isEmpty, makeBackup, MAX_BACKUP_BYTES, NOT_EMPTY } from "./backup.js";
import { Readable } from "node:stream";
import type { Config } from "./config.js";
import { createTables, moveOldMessagesIntoThreads, wipe } from "./db.js";
import { calendarLinkRoutes } from "./calendarLinks.js";
import { familyTimeZone, isTimeZone, makeNotifier, prefsOf, pushKeys, savePrefs, shorten, type Notifier, type PushSender } from "./push.js";
import { botThread, latestThread, listThreads, nameThreadIfNew, newThread, ownThread, type Thread } from "./threads.js";
import { claimReset, makeReset, openReset, RESET_GONE } from "./resets.js";
import { seedFamilyName, tidyFamilyName } from "./familyName.js";
import { markSetupDone, setupRoutes, upgradeSetupMark } from "./setup.js";
import { statsRoutes } from "./stats.js";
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
  notifier: Notifier;
  close: () => Promise<void>;
};

/** A request body as Node Buffers, one piece at a time. */
async function* asBuffers(stream: AsyncIterable<Uint8Array>): AsyncGenerator<Buffer> {
  for await (const chunk of stream) yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
}

export async function createServer(
  config: Config,
  opts: { wipe?: boolean; sendPush?: PushSender; now?: () => Date } = {},
): Promise<Server> {
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  const auth = makeAuth(pool, config);
  await migrateAuth(auth);
  await createTables(pool);
  if (opts.wipe) await wipe(pool);
  await ensureAdmin(auth, pool, config);
  await upgradeSetupMark(pool, config.adminSetupCode);
  await seedFamilyName(pool, config.familyName);
  const notifier = makeNotifier(pool, config, opts.sendPush, opts.now);
  // The family's names last handed to Buddy (see syncAccounts).
  const accountsSent = { sent: "" };
  const clockSent = { sent: "" };
  // While everything is erased or imported, or the moment for a backup is fixed: no outbox
  // collecting, and (erase and import only) no chats. See pauseCollecting and pauseEverything.
  let paused = false;
  let collecting: Promise<void> = Promise.resolve();
  const turns = new Set<Promise<void>>();
  const SETTING_UP = "Family Buddy is being set up right now. Try again in a minute.";
  /** Run `work` with Buddy's outbox not being collected, once any collection under way has finished. */
  async function pauseCollecting<T>(work: () => Promise<T>): Promise<T> {
    paused = true;
    try {
      await collecting;
      await outboxIdle();
      return await work();
    } finally {
      paused = false;
    }
  }
  /** The same, and chats too: waits for chats already being answered, and new ones are turned away. */
  function pauseEverything<T>(work: () => Promise<T>): Promise<T> {
    return pauseCollecting(async () => {
      await Promise.all([...turns]);
      return work();
    });
  }

  const app = new Hono();
  app.use("/api/*", cors({ origin: [config.appOrigin, config.publicUrl], credentials: true }));
  // Refuse oversized requests before reading them: uploads up to about 10 MB, everything else 100 KB.
  const tooBig = (c: Context) => c.json({ error: "That's too big to send." }, 413);
  const UPLOADS = ["/api/calendar/read", "/api/timetable/read", "/api/papers", "/api/food/read", "/api/transcribe"];
  for (const path of UPLOADS) app.use(path, bodyLimit({ maxSize: 10_500_000, onError: tooBig }));
  // A file uploaded into a chat: up to 25 MB, like files Buddy sends (see chatFiles.ts).
  const isChatUpload = (path: string) => /^\/api\/chats\/\d+\/files$/.test(path);
  app.use("/api/chats/:id/files", async (c, next) =>
    isChatUpload(c.req.path) ? bodyLimit({ maxSize: 26_000_000, onError: tooBig })(c, next) : next(),
  );
  // Profile photos are small: the app shrinks them before sending.
  const isPhotoUpload = (path: string) => /^\/api\/photos\/[^/]+$/.test(path);
  app.use("/api/photos/:key", async (c, next) =>
    isPhotoUpload(c.req.path) ? bodyLimit({ maxSize: 2_500_000, onError: tooBig })(c, next) : next(),
  );
  // A family backup being imported (see backup.ts): the whole family's things, so it can be big.
  const IMPORT = "/api/backup/import";
  app.use(IMPORT, bodyLimit({ maxSize: MAX_BACKUP_BYTES, onError: (c) => c.json({ error: "That file is too big to be a Family Buddy backup." }, 413) }));
  app.use("/api/*", async (c, next) =>
    UPLOADS.includes(c.req.path) || isPhotoUpload(c.req.path) || isChatUpload(c.req.path) || c.req.path === IMPORT
      ? next()
      : bodyLimit({ maxSize: 100_000, onError: tooBig })(c, next),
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

  // ---- The family iPad and kids ----
  // A grown-up turns a device into the family iPad (their own sign-in is removed from it). On it,
  // kids tap their photo to get into their own space: their chats, timetable and the groceries.
  // Kids have no accounts; they are the family people Buddy keeps (kind "kid").
  const DEVICE = "fb_device";
  const KID = "fb_kid";
  const hash = (token: string) => createHash("sha256").update(token).digest("hex");
  const longCookie = {
    httpOnly: true,
    sameSite: "Lax" as const,
    secure: config.publicUrl.startsWith("https://"),
    path: "/",
    maxAge: 60 * 60 * 24 * 400, // the most browsers keep a cookie
  };
  type Kid = { id: string; name: string; colour: string; class_name: string };

  async function deviceOf(c: Context): Promise<number | null> {
    const token = getCookie(c, DEVICE);
    if (!token) return null;
    const { rows } = await pool.query(`SELECT id FROM devices WHERE token_hash = $1`, [hash(token)]);
    return rows[0]?.id ?? null;
  }

  async function kidsInFamily(): Promise<Kid[]> {
    const { people } = await botGet<{ people: any[] }>(config, "/people");
    return people
      .filter((p) => p.kind === "kid")
      .map((p) => ({ id: String(p.id), name: String(p.name), colour: String(p.colour ?? ""), class_name: String(p.class_name ?? "") }));
  }

  /** The kid using this family iPad right now, if any. */
  async function kidOf(c: Context): Promise<(Me & { kid: Kid }) | null> {
    const token = getCookie(c, KID);
    if (!token) return null;
    const device = await deviceOf(c);
    if (!device) return null;
    const { rows } = await pool.query(`SELECT person_id FROM kid_sessions WHERE token_hash = $1 AND device_id = $2`, [hash(token), device]);
    if (!rows[0]) return null;
    const kid = (await kidsInFamily().catch(() => [])).find((k) => k.id === rows[0].person_id);
    if (!kid) return null;
    return { id: `kid:${kid.id}`, name: kid.name, username: "", role: "kid", kid };
  }

  /** A grown-up, or else the kid using the family iPad. Only for things kids may do too. */
  const whoAny = async (c: Context): Promise<Me | null> => (await whoIs(c)) ?? (await kidOf(c));

  app.post("/api/device", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const token = randomBytes(32).toString("base64url");
    await pool.query(`INSERT INTO devices (token_hash, made_by) VALUES ($1, $2)`, [hash(token), me.name]);
    // The grown-up's own sign-in comes off this iPad, so kids can't reach grown-up things.
    const out = await auth.api.signOut({ headers: c.req.raw.headers, asResponse: true });
    for (const cookie of out.headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
    setCookie(c, DEVICE, token, longCookie);
    deleteCookie(c, KID, { path: "/" });
    return c.json({ ok: true });
  });

  app.get("/api/device", async (c) => {
    if (!(await deviceOf(c))) return c.json({ familyIpad: false, kid: null });
    // Each check renews the cookies, so a family iPad in use never runs out.
    setCookie(c, DEVICE, getCookie(c, DEVICE)!, longCookie);
    const who = await kidOf(c);
    if (who) setCookie(c, KID, getCookie(c, KID)!, longCookie);
    return c.json({ familyIpad: true, kid: who ? who.kid : null });
  });

  app.get("/api/device/kids", async (c) => {
    if (!(await deviceOf(c))) return c.json({ error: "This isn't the family iPad." }, 401);
    try {
      return c.json(await kidsInFamily());
    } catch {
      return c.json({ error: "Buddy isn't answering right now. Try again in a minute." }, 502);
    }
  });

  app.post("/api/device/kid", async (c) => {
    const device = await deviceOf(c);
    if (!device) return c.json({ error: "This isn't the family iPad." }, 401);
    const id = String((await c.req.json().catch(() => ({}))).id ?? "");
    const kid = (await kidsInFamily().catch(() => [])).find((k) => k.id === id);
    if (!kid) return c.json({ error: "That isn't one of the kids." }, 404);
    // One kid at a time on this iPad: picking someone ends the last kid's turn.
    await pool.query(`DELETE FROM kid_sessions WHERE device_id = $1`, [device]);
    const token = randomBytes(32).toString("base64url");
    await pool.query(`INSERT INTO kid_sessions (token_hash, device_id, person_id) VALUES ($1, $2, $3)`, [hash(token), device, kid.id]);
    setCookie(c, KID, token, longCookie);
    return c.json({ kid });
  });

  app.post("/api/device/leave-kid", async (c) => {
    const device = await deviceOf(c);
    if (device) await pool.query(`DELETE FROM kid_sessions WHERE device_id = $1`, [device]);
    deleteCookie(c, KID, { path: "/" });
    return c.json({ ok: true });
  });

  /** A grown-up signed in on the family iPad makes it an ordinary device again. */
  app.post("/api/device/forget", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const device = await deviceOf(c);
    if (device) await pool.query(`DELETE FROM devices WHERE id = $1`, [device]);
    deleteCookie(c, DEVICE, { path: "/" });
    deleteCookie(c, KID, { path: "/" });
    return c.json({ ok: true });
  });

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

  // ---- Password reset links (see resets.ts) ----
  app.post("/api/family/:id/reset-link", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    if (me.role !== "admin") return c.json({ error: "Only the admin can make reset links." }, 403);
    const id = c.req.param("id");
    if (id === me.id) return c.json({ error: "Change your own password in Me → Password." }, 400);
    const found = await pool.query(`SELECT 1 FROM "user" WHERE id = $1`, [id]);
    if (!found.rowCount) return c.json({ error: "There's nobody like that in the family." }, 404);
    const { code, expiresAt } = await makeReset(pool, id, me.id);
    return c.json({ link: `${config.appOrigin}/reset/${code}`, expiresAt }, 201);
  });

  app.get("/api/reset/:code", async (c) => {
    const who = await openReset(pool, c.req.param("code"));
    return c.json(who ? { valid: true, name: who.name, username: who.username } : { valid: false });
  });

  app.post("/api/reset", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const code = String(body.code ?? "");
    const password = String(body.password ?? "");
    if (password.length < 8) return c.json({ error: "The password needs at least 8 characters." }, 400);
    const who = await openReset(pool, code);
    if (!who) return c.json({ error: RESET_GONE }, 410);
    // Used up first, so a second click at the same moment is turned away.
    if (!(await claimReset(pool, code))) return c.json({ error: RESET_GONE }, 410);
    await setPassword(auth, pool, who.user_id, password);
    // Signed out everywhere else: whoever knew the old password can't stay in.
    await pool.query(`DELETE FROM session WHERE "userId" = $1`, [who.user_id]);
    const signedIn = await auth.api.signInUsername({ body: { username: who.username, password }, returnHeaders: true });
    for (const cookie of signedIn.headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
    const { rows } = await pool.query(`SELECT role FROM "user" WHERE id = $1`, [who.user_id]);
    return c.json({ me: { id: who.user_id, name: who.name, username: who.username, role: rows[0]?.role ?? "member" } });
  });

  // ---- The admin's one-time sign-in link (see setup.ts) ----
  setupRoutes(app, { pool, auth, config });
  // ---- Counts for the hosted sign-up's operator page (see stats.ts) ----
  statsRoutes(app, { pool, config });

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
  const asMessage = (r: any) => ({
    id: r.id,
    sender: r.sender,
    text: r.text,
    createdAt: r.created_at,
    // A question with buttons: which buttons, and whether it's still open (Buddy's own number stays here).
    ...(r.ask_id ? { ask: { choices: String(r.ask_choices ?? "yes,no").split(","), state: r.ask_state ?? "open" } } : {}),
    // A file Buddy sent, or a linked Family paper (see chatFiles.ts).
    ...(fileOfMessage(r) ? { file: fileOfMessage(r) } : {}),
  });

  async function messagesOf(c: Context, thread: Thread | null) {
    if (!thread) return c.json([]);
    const before = Number(c.req.query("before") ?? 0) || 0;
    const { rows } = await pool.query(
      `SELECT * FROM (SELECT m.*, ${FILE_COLUMNS} FROM messages m ${FILE_JOINS}
         WHERE m.thread_id = $1 AND ($2 = 0 OR m.id < $2) ORDER BY m.id DESC LIMIT 100) t
       ORDER BY id`,
      [thread.id, before],
    );
    return c.json(rows.map(asMessage));
  }

  /**
   * Buddy can take a minute or two to answer. If the person stopped waiting (closed the app or
   * the page), tell them the reply is in. If they're still there, they've just seen it.
   */
  async function tellIfGone(c: Context, me: Me, thread: Thread, reply: string) {
    if (!c.req.raw.signal?.aborted) return;
    await notifier
      .notify(me.id, { kind: "chats", title: "Buddy", body: shorten(reply), url: `/chat/${thread.id}`, tag: `chat-${thread.id}`, urgent: true })
      .catch(() => {});
  }

  /** Collect Buddy's outbox straight away. If that fails, the regular check gets it later. */
  async function collectNow() {
    if (paused) return;
    await pollOutbox(pool, config, notifier).catch(() => {});
  }

  async function sendIn(c: Context, me: Me, thread: Thread) {
    const body = await c.req.json().catch(() => ({}));
    const text = String(body.text ?? "").trim();
    if (!text || text.length > MAX_TEXT) return c.json({ error: `A message is 1 to ${MAX_TEXT} characters.` }, 400);
    return sendMessage(c, me, thread, text);
  }

  /** Save my message (with an uploaded file, if any), ask Buddy, and save Buddy's reply. */
  async function sendMessage(c: Context, me: Me, thread: Thread, text: string, upload?: { name: string; mime: string; bytes: Uint8Array }) {
    // While everything is being erased or imported, chats wait (see pauseEverything).
    if (paused) return c.json({ error: SETTING_UP }, 503);
    let finished!: () => void;
    const turn = new Promise<void>((done) => (finished = done));
    turns.add(turn);
    try {
      return await chatTurn(c, me, thread, text, upload);
    } finally {
      turns.delete(turn);
      finished();
    }
  }

  async function chatTurn(c: Context, me: Me, thread: Thread, text: string, upload?: { name: string; mime: string; bytes: Uint8Array }) {
    const db = await pool.connect();
    let savedRow: any;
    try {
      await db.query("BEGIN");
      savedRow = (await db.query(
        `INSERT INTO messages (user_id, thread_id, sender, text) VALUES ($1, $2, 'me', $3) RETURNING *`,
        [me.id, thread.id, text],
      )).rows[0];
      if (upload) {
        await db.query(`INSERT INTO chat_files (message_id, filename, mime, size, data) VALUES ($1, $2, $3, $4, $5)`, [
          savedRow.id, upload.name, upload.mime, upload.bytes.length, Buffer.from(upload.bytes),
        ]);
      }
      await db.query("COMMIT");
    } catch (problem) {
      await db.query("ROLLBACK");
      throw problem;
    } finally {
      db.release();
    }
    await nameThreadIfNew(pool, thread, text || (upload ? upload.name : ""));
    const mine = asMessage(
      upload ? { ...savedRow, thread_id: thread.id, file_name: upload.name, file_mime: upload.mime, file_size: upload.bytes.length } : savedRow,
    );
    // Buddy reads photos and PDFs (up to 10 MB, as on Telegram); anything else is only named to it.
    const readable = upload && upload.bytes.length <= 10_000_000 && (/^image\/(jpeg|png|webp|gif)$/.test(upload.mime) || upload.mime === "application/pdf");
    const file = upload
      ? { name: upload.name, mime: upload.mime, ...(readable ? { data: Buffer.from(upload.bytes).toString("base64") } : {}) }
      : undefined;
    let answer: { reply: string; outboxId: number | null };
    try {
      answer = await askBot(config, { chatId: `app:${me.id}`, name: me.name, userId: me.id, text, thread: botThread(thread), kid: me.role === "kid", file });
    } catch (problem) {
      // If Buddy answers later, the reply arrives through the outbox.
      if (problem instanceof BotUnreachable) return c.json({ mine, error: BOT_DOWN }, 502);
      throw problem;
    }
    // A question with Yes / No buttons, or a file, that Buddy sent during this turn waits in its
    // outbox. Collect it now, so it shows with the reply instead of up to 15 seconds later.
    await collectNow();
    if (!answer.reply) return c.json({ mine, reply: null }, 201);
    const saved2 = await pool.query(
      `INSERT INTO messages (user_id, thread_id, sender, text, outbox_id) VALUES ($1, $2, 'buddy', $3, $4)
       ON CONFLICT (outbox_id) DO NOTHING RETURNING *`,
      [me.id, thread.id, answer.reply, answer.outboxId],
    );
    // Already collected from the outbox a moment ago: use that copy.
    const row = saved2.rows[0] ?? (await pool.query(`SELECT * FROM messages WHERE outbox_id = $1`, [answer.outboxId])).rows[0];
    if (saved2.rows[0]) await tellIfGone(c, me, thread, answer.reply);
    return c.json({ mine, reply: asMessage(row) }, 201);
  }

  app.get("/api/chats", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    return c.json(await listThreads(pool, me.id));
  });

  app.post("/api/chats", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await newThread(pool, me.id);
    return c.json({ id: t.id, title: t.title, createdAt: t.created_at, activeAt: t.created_at, last: null }, 201);
  });

  app.get("/api/chats/:id", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    return c.json({ id: t.id, title: t.title, createdAt: t.created_at });
  });

  app.get("/api/chats/:id/messages", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    return messagesOf(c, t);
  });

  // A file in a chat: only for the chat's owner. A linked paper also needs a grown-up, and
  // the paper must still be saved (a removed paper is gone from chats too).
  app.get("/api/chats/:id/messages/:mid/file", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    const mid = Number(c.req.param("mid"));
    if (!t || !Number.isInteger(mid)) return c.json({ error: "That file isn't here." }, 404);
    const { rows } = await pool.query(
      `SELECT f.filename, f.mime, f.data, m.paper_id FROM messages m LEFT JOIN chat_files f ON f.message_id = m.id
       WHERE m.id = $1 AND m.thread_id = $2`,
      [mid, t.id],
    );
    const row = rows[0];
    let file: { filename: string; mime: string; data: Buffer } | null = row?.filename ? row : null;
    if (!file && row?.paper_id != null && !me.id.startsWith("kid:") && (await whoIs(c))) {
      const paper = await pool.query(`SELECT filename, mime, data FROM papers WHERE id = $1`, [row.paper_id]);
      file = paper.rows[0] ?? null;
    }
    if (!file) return c.json({ error: "That file isn't here." }, 404);
    return c.body(new Uint8Array(file.data), 200, fileHeaders(file.mime, file.filename));
  });

  // Me → Files. Every grown-up sees every family file (kids' chats too) and may delete any;
  // a kid sees only files in their own chats and can't delete. Family papers stay in Family papers.
  async function ownerNames() {
    const people = await pool.query(`SELECT id, name FROM "user"`);
    const names = new Map<string, string>(people.rows.map((r) => [r.id, r.name]));
    for (const k of await kidsInFamily().catch(() => [])) names.set(`kid:${k.id}`, k.name);
    return names;
  }

  app.get("/api/files", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const kid = me.role === "kid";
    const { rows } = await pool.query(
      `SELECT m.id, m.thread_id, m.user_id, m.sender, m.created_at, f.filename, f.mime, f.size
       FROM chat_files f JOIN messages m ON m.id = f.message_id
       WHERE ($1::text IS NULL OR m.user_id = $1) ORDER BY m.id DESC LIMIT 500`,
      [kid ? me.id : null],
    );
    const names = await ownerNames();
    return c.json(rows.map((r) => ({
      id: r.id,
      chat: r.thread_id,
      owner: names.get(r.user_id) ?? "Someone",
      from: r.sender === "me" ? "me" : "buddy",
      name: r.filename,
      mime: r.mime,
      size: r.size,
      createdAt: r.created_at,
      url: `/api/files/${r.id}`,
    })));
  });

  app.get("/api/files/:id", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "That file isn't here." }, 404);
    const { rows } = await pool.query(
      `SELECT f.filename, f.mime, f.data FROM chat_files f JOIN messages m ON m.id = f.message_id
       WHERE f.message_id = $1 AND ($2::text IS NULL OR m.user_id = $2)`,
      [id, me.role === "kid" ? me.id : null],
    );
    const file = rows[0];
    if (!file) return c.json({ error: "That file isn't here." }, 404);
    return c.body(new Uint8Array(file.data), 200, fileHeaders(file.mime, file.filename));
  });

  app.post("/api/files/:id/remove", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    if (me.role === "kid") return c.json({ error: "Only grown-ups can delete files." }, 403);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "That file isn't here." }, 404);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const gone = await db.query(`DELETE FROM chat_files WHERE message_id = $1`, [id]);
      if (gone.rowCount) await db.query(`UPDATE messages SET file_removed = true WHERE id = $1`, [id]);
      await db.query("COMMIT");
      return gone.rowCount ? c.json({ ok: true }) : c.json({ error: "That file isn't here." }, 404);
    } catch (problem) {
      await db.query("ROLLBACK");
      throw problem;
    } finally {
      db.release();
    }
  });

  // Upload a file into one of my chats (grown-ups and kids). Kept with my message, and Buddy is sent it.
  app.post("/api/chats/:id/files", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const file = form.file;
    if (!(file instanceof File)) return c.json({ error: "Choose the file first." }, 400);
    if (file.size > MAX_FILE_BYTES) return c.json({ error: "That file is too big. The most is 25 MB." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = safeFileName(tidy(file.name, 120) || "file");
    const mime = bytes.length ? fileKind(bytes, name) : null;
    if (!mime) return c.json({ error: "Buddy can't take that kind of file. Photos, videos, PDFs and Office files are fine." }, 422);
    const text = String(form.text ?? "").trim();
    if (text.length > MAX_TEXT) return c.json({ error: `A message is at most ${MAX_TEXT} characters.` }, 400);
    return sendMessage(c, me, t, text, { name, mime, bytes });
  });

  app.post("/api/chats/:id/messages", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    return sendIn(c, me, t);
  });

  // A tap on Yes / Always allow / No under one of Buddy's questions. Only the person it was
  // asked in the chat of can tap, once, and only a button it offered. Buddy checks again.
  app.post("/api/chats/:id/messages/:mid/answer", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const t = await ownThread(pool, me.id, c.req.param("id"));
    if (!t) return c.json({ error: "That chat isn't here." }, 404);
    const mid = Number(c.req.param("mid"));
    const { rows } = await pool.query(
      `SELECT * FROM messages WHERE id = $1 AND thread_id = $2 AND ask_id IS NOT NULL`,
      [Number.isInteger(mid) ? mid : 0, t.id],
    );
    const question = rows[0];
    if (!question) return c.json({ error: "That question isn't here." }, 404);
    if (question.ask_state !== "open") return c.json({ error: "This question was already answered." }, 409);
    const body = await c.req.json().catch(() => ({}));
    const choice = String(body.choice ?? "");
    if (!String(question.ask_choices).split(",").includes(choice)) return c.json({ error: "That isn't one of the buttons." }, 400);
    // A one-time code goes straight on to Buddy (and into the website); it is never stored here.
    const code = choice === "code" ? String(body.code ?? "").trim() : undefined;
    if (choice === "code" && !/^[A-Za-z0-9-]{3,12}$/.test(code!)) {
      return c.json({ error: "That doesn't look like a code. Type just the code, like 482913." }, 422);
    }
    // Closed first, so a second tap can't slip in while Buddy works on the first.
    const claimed = await pool.query(`UPDATE messages SET ask_state = $2 WHERE id = $1 AND ask_state = 'open'`, [question.id, choice]);
    if (!claimed.rowCount) return c.json({ error: "This question was already answered." }, 409);
    let answer: { outcome: string; reply: string | null; outbox_id: number | null };
    try {
      const res = await fetch(`${config.botUrl}/approvals/answer`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
        body: JSON.stringify({ number: question.ask_id, choice, user_id: me.id, ...(code ? { code } : {}) }),
        signal: AbortSignal.timeout(config.botTimeoutMs),
      });
      if (!res.ok) throw new Error(`bot answered ${res.status}`);
      answer = (await res.json()) as typeof answer;
    } catch {
      await pool.query(`UPDATE messages SET ask_state = 'open' WHERE id = $1`, [question.id]);
      return c.json({ error: BOT_DOWN }, 502);
    }
    if (answer.outcome === "bad code") {
      await pool.query(`UPDATE messages SET ask_state = 'open' WHERE id = $1`, [question.id]);
      return c.json({ error: "That doesn't look like a code. Type just the code, like 482913." }, 422);
    }
    const state = ["yes", "always", "no", "late", "code"].includes(answer.outcome) ? answer.outcome : "closed";
    await pool.query(`UPDATE messages SET ask_state = $2 WHERE id = $1`, [question.id, state]);
    // A file or a new question Buddy sent after the Yes: collect it now (see sendMessage).
    await collectNow();
    let reply = null;
    if (answer.reply) {
      const saved = await pool.query(
        `INSERT INTO messages (user_id, thread_id, sender, text, outbox_id) VALUES ($1, $2, 'buddy', $3, $4)
         ON CONFLICT (outbox_id) DO NOTHING RETURNING *`,
        [me.id, t.id, answer.reply, answer.outbox_id],
      );
      const row = saved.rows[0] ?? (await pool.query(`SELECT * FROM messages WHERE outbox_id = $1`, [answer.outbox_id])).rows[0];
      reply = row ? asMessage(row) : null;
      if (saved.rows[0]) await tellIfGone(c, me, t, answer.reply);
    }
    return c.json({ state, reply });
  });

  app.get("/api/messages", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    return messagesOf(c, await latestThread(pool, me.id, false));
  });

  app.post("/api/messages", async (c) => {
    const me = await whoAny(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    return sendIn(c, me, (await latestThread(pool, me.id))!);
  });

  // ---- Lists (kept by Buddy; the server passes them through) ----
  const LISTS_DOWN = "Buddy isn't answering right now. Try again in a minute.";
  // A list's name as it's kept: up to 60 letters, plus "#p" and a mark for a private list (see bot/sharing.py).
  const listName = (c: Context) => c.req.param("name")!.trim().toLowerCase().slice(0, 80);

  // Each list is for the whole family, just one person, or chosen people (see bot/sharing.py).
  // Buddy decides who sees what, always told who is asking; someone else's private list is "not found".
  const listPath = (c: Context, rest = "") => `/lists/${encodeURIComponent(listName(c))}${rest}`;

  app.get("/api/lists", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    try {
      const { lists } = await botGet<{ lists: { name: string; count: number }[] }>(config, `/lists?user_id=${encodeURIComponent(me.id)}`);
      return c.json(lists);
    } catch {
      return c.json({ error: LISTS_DOWN }, 502);
    }
  });

  /** A grown-up, or a kid on the family iPad for the groceries (the only list kids can use). */
  async function listUser(c: Context): Promise<Me | Response> {
    const me = await whoIs(c);
    if (me) return me;
    const kid = await kidOf(c);
    if (!kid) return c.json({ error: "Please sign in." }, 401);
    return listName(c) === "groceries" ? kid : c.json({ error: "That list is for grown-ups." }, 403);
  }

  app.get("/api/lists/:name", async (c) => {
    const me = await listUser(c);
    if (me instanceof Response) return me;
    return viaBot(c, "GET", listPath(c) + `?user_id=${encodeURIComponent(me.id)}`);
  });

  app.post("/api/lists/:name/items", async (c) => {
    const me = await listUser(c);
    if (me instanceof Response) return me;
    const given = await c.req.json().catch(() => ({}));
    const text = String(given.text ?? "").trim();
    if (!text || text.length > 200) return c.json({ error: "Type what to add (up to 200 characters)." }, 400);
    // "private" only matters when this starts a new list: then it's just for whoever made it.
    return viaBot(c, "POST", listPath(c, "/add"), { items: [text], by: me.name, user_id: me.id, private: given.private === true }, 201);
  });

  // Ticking keeps the item, marked bought (or done) by whoever ticked it; undo puts it back.
  async function listAction(c: Context, path: string, body: (me: Me) => unknown, needsItem: boolean) {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const given = await c.req.json().catch(() => ({}));
    const item = String(given?.item ?? "").trim();
    if (needsItem && !item) return c.json({ error: "Which item?" }, 400);
    return viaBot(c, "POST", listPath(c, `/${path}`), { ...(body(me) as object), items: item ? [item] : [], user_id: me.id });
  }

  app.post("/api/lists/:name/done", (c) => listAction(c, "tick", (me) => ({ by: me.name }), true));
  app.post("/api/lists/:name/undo", (c) => listAction(c, "untick", () => ({}), true));
  app.post("/api/lists/:name/delete", (c) => listAction(c, "remove", () => ({}), true));

  app.post("/api/lists/:name/edit", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const given = await c.req.json().catch(() => ({}));
    const item = String(given?.item ?? "").trim();
    const text = String(given?.text ?? "").trim();
    if (!item || !text || text.length > 200) return c.json({ error: "Type what the item should say." }, 400);
    return viaBot(c, "POST", listPath(c, "/edit"), { item, text, user_id: me.id });
  });

  app.post("/api/lists/:name/archive-bought", (c) => listAction(c, "archive-done", () => ({}), false));
  app.post("/api/lists/:name/clear", (c) => listAction(c, "clear", () => ({}), false));
  app.post("/api/lists/:name/archive", async (c) => {
    const given = await c.req.raw.clone().json().catch(() => ({}));
    return listAction(c, given?.archived === false ? "unarchive" : "archive", () => ({}), false);
  });

  // Rename a list: its owner (or the admin, for an old list nobody owns). Buddy checks and answers
  // with where the list is kept now, for the app to open.
  app.post("/api/lists/:name/rename", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const to = String((await c.req.json().catch(() => ({})))?.to ?? "").trim();
    if (!to || to.length > 60) return c.json({ error: "Type the new name (up to 60 characters)." }, 400);
    return viaBot(c, "POST", listPath(c, "/rename"), { user_id: me.id, to });
  });

  // Who can see a list: null for the whole family, or the account ids of the people (you're always one).
  app.post("/api/lists/:name/share", async (c) => {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    const given = await c.req.json().catch(() => ({}));
    let people: string[] | null = null;
    if (Array.isArray(given?.people)) {
      const { rows } = await pool.query(`SELECT id FROM "user" WHERE id = ANY($1)`, [given.people.map(String).slice(0, 50)]);
      people = [me.id, ...rows.map((r) => r.id).filter((id: string) => id !== me.id)];
    }
    return viaBot(c, "POST", listPath(c, "/share"), { user_id: me.id, people });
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
    if (!(await whoAny(c))) return c.json({ error: "Please sign in." }, 401);
    const { rows } = await pool.query(`SELECT key, updated_at FROM photos ORDER BY key`);
    return c.json(Object.fromEntries(rows.map((r) => [r.key, new Date(r.updated_at).getTime()])));
  });

  app.get("/api/photos/:key", async (c) => {
    if (!(await whoAny(c))) return c.json({ error: "Please sign in." }, 401);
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
    await papersChanged(pool, config);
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
    if (rowCount) await papersChanged(pool, config);
    return rowCount ? c.json({ ok: true }) : c.json({ error: "No such paper." }, 404);
  });

  app.post("/api/papers/:id/remove", async (c) => {
    if (!(await whoIs(c))) return c.json({ error: "Please sign in." }, 401);
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "No such paper." }, 404);
    const { rowCount } = await pool.query(`DELETE FROM papers WHERE id = $1`, [id]);
    if (rowCount) await papersChanged(pool, config);
    return rowCount ? c.json({ ok: true }) : c.json({ error: "No such paper." }, 404);
  });

  app.get("/api/calendar", async (c) => {
    const kid = (await signedIn(c)) ? null : await kidOf(c);
    if (!kid && !(await signedIn(c))) return needSignIn(c);
    const q = new URLSearchParams({ from: c.req.query("from") ?? "", to: c.req.query("to") ?? "" });
    const res = await viaBot(c, "GET", `/calendar?${q}`);
    if (res.status !== 200) return res;
    const events = ((await res.json()) as { events: { who?: string[]; private?: boolean }[] }).events;
    if (!kid) return c.json(events);
    // A kid sees every family event except ones a grown-up kept from the kids.
    return c.json(events.filter((e) => !(e as { private?: boolean }).private));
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
    if (!(await signedIn(c))) {
      const kid = await kidOf(c);
      if (!kid) return needSignIn(c);
      if (c.req.param("name")!.trim().toLowerCase() !== kid.name.toLowerCase()) return c.json({ error: "That's someone else's timetable." }, 403);
    }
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

  // ---- Food in school ----
  // The school's menu by day. Grown-ups upload or fix it; everyone, kids too, can see it;
  // a kid on the family iPad says Yum or Not for me.
  const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

  // ---- The logins vault (admin only) ----
  // Website logins for Buddy to sign in with. Passwords are never sent back to the app.
  async function adminOnly(c: Context): Promise<Me | Response> {
    const me = await whoIs(c);
    if (!me) return c.json({ error: "Please sign in." }, 401);
    if (me.role !== "admin") return c.json({ error: "Only the admin can see saved logins." }, 403);
    return me;
  }
  async function loginChange(c: Context, change: () => Promise<void>, ok = 200) {
    try {
      await change();
    } catch (problem) {
      if (problem instanceof LoginError) return c.json({ error: problem.message }, problem.status);
      throw problem;
    }
    // Buddy gets the new list now; if it isn't running, it gets it when it is (see syncLogins).
    await pushLogins(pool, config).catch(() => {});
    return c.json({ ok: true }, ok as 200);
  }
  const loginId = (c: Context) => Number(c.req.param("id")) || 0;

  app.get("/api/logins", async (c) => {
    const me = await adminOnly(c);
    if (me instanceof Response) return me;
    const logins = await loginsForScreen(pool);
    // Which ones this admin said "Always allow" to (asked once, then never again).
    let always: string[] = [];
    try {
      always = (await botGet<{ keys: string[] }>(config, `/approvals/always?${new URLSearchParams({ user_id: me.id })}`)).keys;
    } catch {
      always = [];
    }
    return c.json(logins.map((l) => ({ ...l, alwaysAllowed: always.includes("sign_in:" + l.name.toLowerCase()) })));
  });
  app.post("/api/logins", async (c) => {
    const me = await adminOnly(c);
    if (me instanceof Response) return me;
    const b = await c.req.json().catch(() => ({}));
    return loginChange(c, () => addLogin(pool, config, me.name, b), 201);
  });
  app.post("/api/logins/:id/edit", async (c) => {
    const me = await adminOnly(c);
    if (me instanceof Response) return me;
    const b = await c.req.json().catch(() => ({}));
    return loginChange(c, () => changeLogin(pool, config, loginId(c), b));
  });
  app.post("/api/logins/:id/remove", async (c) => {
    const me = await adminOnly(c);
    if (me instanceof Response) return me;
    return loginChange(c, () => removeLogin(pool, loginId(c)));
  });
  /** Back to asking every time, after "Always allow". */
  app.post("/api/logins/:id/ask-again", async (c) => {
    const me = await adminOnly(c);
    if (me instanceof Response) return me;
    const { rows } = await pool.query(`SELECT name FROM logins WHERE id = $1`, [loginId(c)]);
    if (!rows[0]) return c.json({ error: "That login isn't here." }, 404);
    try {
      await botPost(config, "/approvals/always/stop", { user_id: me.id, key: "sign_in:" + rows[0].name.toLowerCase() });
    } catch {
      return c.json({ error: "Buddy isn't answering right now. Try again in a minute." }, 502);
    }
    return c.json({ ok: true });
  });

  // ---- The family's name ----
  // Shown as "<name> Buddy". Any grown-up can set it; everyone in the family (and the family
  // iPad's "Who's using?" screen) can see it.
  app.get("/api/family-name", async (c) => {
    if (!(await whoAny(c)) && !(await deviceOf(c))) return needSignIn(c);
    const { rows } = await pool.query(`SELECT value->>'name' AS name FROM settings WHERE key = 'family_name'`);
    return c.json({ name: rows[0]?.name ?? "" });
  });

  /** The admin changes a grown-up's display name (their own too). It shows everywhere at once. */
  app.post("/api/family/:id/name", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    if (me.role !== "admin") return c.json({ error: "Only the family admin can change names." }, 403);
    const b = await c.req.json().catch(() => ({}));
    const name = String(b.name ?? "").split(/\s+/).filter(Boolean).join(" ").slice(0, 40);
    if (!name) return c.json({ error: "Type a name." }, 400);
    const { rowCount } = await pool.query(`UPDATE "user" SET name = $1, "updatedAt" = now() WHERE id = $2`, [name, c.req.param("id")]);
    if (!rowCount) return c.json({ error: "That person couldn't be found." }, 404);
    return c.json({ name });
  });

  app.put("/api/family-name", async (c) => {
    if (!(await whoIs(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    const name = tidyFamilyName(String(b.name ?? ""));
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ('family_name', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
      [JSON.stringify({ name })],
    );
    return c.json({ name });
  });

  // ---- The Speak button ----
  // With Sarvam chosen in AI model (and its key saved), the app sends what was said here and
  // Sarvam turns it into text. Otherwise the app uses the browser's own speech-to-text.
  app.get("/api/transcribe", async (c) => {
    if (!(await whoAny(c))) return needSignIn(c);
    return c.json({ sarvam: Boolean(await voiceKey(pool, config)) });
  });

  app.post("/api/transcribe", async (c) => {
    if (!(await whoAny(c))) return needSignIn(c);
    const key = await voiceKey(pool, config);
    if (!key) return c.json({ error: "Sarvam isn't set up for the Speak button.", useBrowser: true }, 409);
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const audio = form["audio"];
    if (!(audio instanceof File) || !audio.type.startsWith("audio/") && !audio.type.startsWith("video/webm") && !audio.type.startsWith("video/mp4")) {
      return c.json({ error: "That isn't a recording." }, 400);
    }
    if (audio.size > 5_000_000) return c.json({ error: "That's too long. Keep it under 30 seconds." }, 400);
    const toSarvam = new FormData();
    // Sarvam refuses a type with details on it, like Chrome's "audio/webm;codecs=opus": send plain "audio/webm".
    const plainType = audio.type.split(";")[0].trim();
    toSarvam.append("file", new Blob([await audio.arrayBuffer()], { type: plainType }), audio.name || "speech.webm");
    toSarvam.append("model", "saaras:v4");
    // "translit": what's said comes back in English letters, so Telugu "రేపు డాన్స్ క్లాస్ ఎప్పుడు"
    // reads "repu dance class eppudu". English stays English.
    toSarvam.append("mode", "translit");
    toSarvam.append("language_code", "unknown"); // Sarvam works out the language: English, Hindi…
    let res: Response;
    try {
      res = await fetch(`${config.sarvamUrl}/speech-to-text`, {
        method: "POST",
        headers: { "api-subscription-key": key },
        body: toSarvam,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (problem) {
      console.log("Speak: couldn't reach Sarvam:", String(problem).slice(0, 200));
      return c.json({ error: "Couldn't reach Sarvam. Try again, or type instead." }, 502);
    }
    if (!res.ok) {
      // Sarvam's reason, for the server log (never the key or the recording).
      const reason = await res.text().catch(() => "");
      console.log(`Speak: Sarvam answered ${res.status} for ${audio.type}, ${audio.size} bytes:`, reason.slice(0, 300));
      const plain = res.status === 401 || res.status === 403 ? "Sarvam didn't accept the key. Check it in Me → AI model." : "Sarvam couldn't turn that into text. Try again, or type instead.";
      return c.json({ error: plain }, 502);
    }
    const body = (await res.json().catch(() => ({}))) as { transcript?: string };
    return c.json({ text: String(body.transcript ?? "").trim() });
  });

  // ---- Meals at home ----
  // What the family plans to eat. Grown-ups plan; everyone, kids too, can see.
  app.get("/api/meals", async (c) => {
    if (!(await whoAny(c))) return needSignIn(c);
    const from = c.req.query("from") ?? "";
    const to = c.req.query("to") ?? "";
    if (!isDay(from) || !isDay(to)) return c.json({ error: "Pick the days to show." }, 400);
    return viaBot(c, "GET", `/meals?${new URLSearchParams({ from, to })}`);
  });

  app.post("/api/meals", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    return viaBot(c, "POST", "/meals", { days: b.days && typeof b.days === "object" ? b.days : {} });
  });

  app.get("/api/food", async (c) => {
    if (!(await whoAny(c))) return needSignIn(c);
    const from = c.req.query("from") ?? "";
    const to = c.req.query("to") ?? "";
    if (!isDay(from) || !isDay(to)) return c.json({ error: "Pick the days to show." }, 400);
    return viaBot(c, "GET", `/food?${new URLSearchParams({ from, to })}`);
  });

  app.post("/api/food/read", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
    const file = form["file"];
    if (!(file instanceof File)) return c.json({ error: "Choose a photo or PDF of the menu." }, 400);
    if (file.size > 10_000_000) return c.json({ error: "That file is too big. The most is 10 MB." }, 400);
    const week = String(form["week"] ?? "");
    if (!isDay(week)) return c.json({ error: "Pick which week the menu is for." }, 400);
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    return viaBot(c, "POST", "/food/read", { data, kind: file.type, filename: file.name, week }, 200, 240_000);
  });

  app.post("/api/food", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    const days = b.days && typeof b.days === "object" ? b.days : {};
    return viaBot(c, "POST", "/food", { days, source: String(b.source ?? "").slice(0, 120) });
  });

  app.post("/api/food/vote", async (c) => {
    if (await signedIn(c)) return c.json({ error: "Only the kids vote on their food." }, 403);
    const kid = await kidOf(c);
    if (!kid) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    if (!isDay(b.date)) return c.json({ error: "Which day?" }, 400);
    // Always as the kid using the iPad, whatever the request says.
    return viaBot(c, "POST", "/food/vote", { date: b.date, kid: kid.name, vote: b.vote });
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

  // What Buddy remembers about each family member (Me, About the family). Grown-ups only,
  // health facts included; a kid on the family iPad can't reach any of it.
  app.get("/api/notes", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    return viaBot(c, "GET", "/notes");
  });
  app.post("/api/notes", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    return viaBot(c, "POST", "/notes", { person: b.person ?? "", kind: b.kind ?? "", text: b.text ?? "" });
  });
  app.post("/api/notes/:id/edit", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    const changes: Record<string, unknown> = {};
    for (const key of ["person", "kind", "text"]) if (key in b) changes[key] = b[key];
    return viaBot(c, "POST", `/notes/${safeId(c)}/edit`, changes);
  });
  app.post("/api/notes/:id/remove", async (c) => {
    if (!(await signedIn(c))) return needSignIn(c);
    return viaBot(c, "POST", `/notes/${safeId(c)}/remove`, {});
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
      if (problem instanceof AiSettingsError) return c.json({ error: problem.message, ...(problem.problem ? { problem: problem.problem } : {}) }, problem.status);
      throw problem;
    }
    return c.json(await aiForScreen(pool, config));
  });

  // ---- Notifications (see push.ts). Grown-ups only: the kids' iPad gets none. ----
  app.get("/api/notifications", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM push_devices WHERE user_id = $1`, [me.id]);
    return c.json({ key: (await pushKeys(pool)).publicKey, prefs: await prefsOf(pool, me.id), devices: rows[0].n });
  });

  // This device's address to send to, from the browser. A shared computer moves to whoever turned it on last.
  app.post("/api/notifications/devices", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    const b = await c.req.json().catch(() => ({}));
    const endpoint = String(b?.endpoint ?? "");
    const p256dh = String(b?.keys?.p256dh ?? "");
    const authKey = String(b?.keys?.auth ?? "");
    const fine = (v: string, most: number) => v.length > 0 && v.length <= most && /^[A-Za-z0-9_\-=]+$/.test(v);
    if (!/^https:\/\/[^\s]+$/.test(endpoint) || endpoint.length > 1000 || !fine(p256dh, 200) || !fine(authKey, 100)) {
      return c.json({ error: "This browser sent something odd. Try turning notifications on again." }, 400);
    }
    await pool.query(
      `INSERT INTO push_devices (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4`,
      [me.id, endpoint, p256dh, authKey],
    );
    return c.json({ ok: true }, 201);
  });

  // Turned off on this device, or signing out of it. Anyone may remove a device address they hold.
  app.post("/api/notifications/devices/remove", async (c) => {
    const b = await c.req.json().catch(() => ({}));
    await pool.query(`DELETE FROM push_devices WHERE endpoint = $1`, [String(b?.endpoint ?? "")]);
    return c.json({ ok: true });
  });

  // The time zone of the phone or computer someone is using: their quiet hours follow it, and the
  // admin's sets the family's clock for Buddy. The app sends it each time it opens.
  app.post("/api/notifications/timezone", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    const tz = (await c.req.json().catch(() => ({})))?.tz;
    if (!isTimeZone(tz)) return c.json({ error: "That isn't a time zone." }, 400);
    if ((await prefsOf(pool, me.id)).tz !== tz) await savePrefs(pool, me.id, { ...(await prefsOf(pool, me.id)), tz });
    return c.json({ ok: true });
  });

  app.put("/api/notifications/prefs", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    return c.json(await savePrefs(pool, me.id, await c.req.json().catch(() => ({}))));
  });

  app.post("/api/notifications/test", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    await notifier.notify(me.id, { kind: "chats", title: "Buddy", body: "Notifications are working 👋", url: "/me", tag: "test", urgent: true });
    return c.json({ ok: true });
  });

  // ---- Backup: download everything, erase everything, import a backup (admin only, see backup.ts) ----

  app.get("/api/backup/status", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    if (me.role !== "admin") return c.json({ error: "Only the family admin can see this." }, 403);
    const last = (await pool.query(`SELECT value FROM settings WHERE key = 'last_backup'`)).rows[0]?.value ?? null;
    try {
      return c.json({ empty: await isEmpty(pool, config), lastDownloaded: last });
    } catch (problem) {
      if (problem instanceof BackupError) return c.json({ error: problem.message, lastDownloaded: last }, problem.status);
      throw problem;
    }
  });

  app.get("/api/backup", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    if (me.role !== "admin") return c.json({ error: "Only the family admin can download everything." }, 403);
    if (paused) return c.json({ error: SETTING_UP }, 409);
    let zipped;
    try {
      // Buddy's outbox waits while the moment is fixed, so nothing falls between the two halves.
      zipped = await pauseCollecting(() =>
        makeBackup(pool, config, () => {
          pool.query(
            `INSERT INTO settings (key, value) VALUES ('last_backup', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
            [JSON.stringify(new Date().toISOString())],
          ).catch(() => {});
        }),
      );
    } catch (problem) {
      if (problem instanceof BackupError) return c.json({ error: problem.message }, problem.status);
      throw problem;
    }
    const day = new Date().toISOString().slice(0, 10);
    return new Response(Readable.toWeb(zipped) as ReadableStream, {
      headers: {
        "content-type": "application/gzip",
        "content-disposition": `attachment; filename="family-buddy-backup-${day}.tar.gz"`,
        "cache-control": "no-store",
      },
    });
  });

  app.post("/api/backup/erase", async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    if (me.role !== "admin") return c.json({ error: "Only the family admin can erase everything." }, 403);
    if ((await c.req.json().catch(() => ({})))?.confirm !== "ERASE") return c.json({ error: "Type ERASE to confirm." }, 400);
    if (paused) return c.json({ error: SETTING_UP }, 409);
    try {
      await pauseEverything(async () => {
        const admin = await pool.query(`SELECT id FROM "user" WHERE username = $1`, [config.adminUsername]);
        await eraseEverything(pool, config, [me.id, ...admin.rows.map((r) => r.id)]);
      });
    } catch (problem) {
      if (problem instanceof BackupError) return c.json({ error: problem.message }, problem.status);
      throw problem;
    }
    await afterStartingOver();
    return c.json({ ok: true });
  });

  app.post(IMPORT, async (c) => {
    const me = await whoIs(c);
    if (!me) return needSignIn(c);
    if (me.role !== "admin") return c.json({ error: "Only the family admin can import a backup." }, 403);
    if (paused) return c.json({ error: SETTING_UP }, 409);
    const body = c.req.raw.body;
    if (!body) return c.json({ error: "Choose a backup file first." }, 400);
    let done;
    try {
      done = await pauseEverything(async () => {
        // Only into an empty Family Buddy, so nothing of value can be overwritten.
        if (!(await isEmpty(pool, config))) throw new BackupError(409, NOT_EMPTY);
        return importBackup(pool, config, asBuffers(Readable.fromWeb(body as never)));
      });
    } catch (problem) {
      if (problem instanceof BackupError) return c.json({ error: problem.message }, problem.status);
      throw problem;
    }
    await moveOldMessagesIntoThreads(pool).catch(() => {});
    await afterStartingOver();
    return c.json({ ok: true, made: done.made, keysReadable: done.keysReadable });
  });

  /** After erasing or importing: the admin from this server's settings can always sign in, and Buddy is told the family afresh. */
  async function afterStartingOver() {
    await ensureAdmin(auth, pool, config).catch((problem) => console.error("Couldn't set up the admin:", problem));
    // The admin is already set up (or came in with the backup), so the one-time link stays closed.
    await markSetupDone(pool, config.adminSetupCode ?? "").catch(() => {});
    accountsSent.sent = "";
    clockSent.sent = "";
    void collect().catch(() => {});
  }

  // ---- The family calendar on people's phones (see calendarLinks.ts) ----
  calendarLinkRoutes(app, { pool, config, whoIs, notifier, now: opts.now ?? (() => new Date()) });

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
    pollOutbox: () => collect(),
    notifier,
    close: () => pool.end(),
  };

  async function collect() {
    if (paused) return;
    const run = collectAll();
    collecting = run.catch(() => {});
    await run;
  }

  async function collectAll() {
    await syncAi(pool, config).catch(() => {});
    await syncLogins(pool, config).catch(() => {});
    await syncPapers(pool, config).catch(() => {});
    await syncAccounts(pool, config, accountsSent).catch(() => {});
    const tz = await familyTimeZone(pool).catch(() => undefined);
    await syncClock(config, tz, clockSent).catch(() => {});
    // Before the outbox, so these still happen while Buddy is down.
    await notifier.sendWaiting().catch(() => {});
    await warnAboutPapers(
      pool,
      (userId, text, key) => notifier.notify(userId, { kind: "papers", title: "Family papers", body: text, url: "/lists/papers", tag: key }),
      (opts.now ?? (() => new Date()))(),
      tz,
    ).catch(() => {});
    await pollOutbox(pool, config, notifier);
  }
}
