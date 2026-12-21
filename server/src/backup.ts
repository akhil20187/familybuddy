// The family's backup file, in Me → Backup (admin only):
//   - "Download everything" makes one .tar.gz of everything the family has on this server;
//   - "Erase everything" empties this Family Buddy, keeping only the admin;
//   - "Import from a backup" brings a family in, and only on an empty Family Buddy, so nothing
//     of value can be overwritten and a failed import is simply tried again.
//
// Inside the file (any unzip tool opens it):
//   README.txt                what this file is, in plain words
//   backup.json               when it was made, what's in it, and each table's columns
//   server/<table>/<n>.jsonl  the server's tables (accounts, chats, photos, papers…), one row per line,
//                             in an order where each table comes after the tables it points to
//   buddy.tar.gz              Buddy's own files: lists, notes, reminders, calendar (see bot/backup.py)
//
// Never in it: who is signed in right now (everyone signs in again after an import), and
// DATA_KEY, so saved AI keys and website logins stay scrambled; on a server with another
// DATA_KEY they need typing in again.
//
// An import reads the file a piece at a time (a family with many papers can be big), inside one
// database step that is only kept if Buddy took its part too.
import { Readable, pipeline } from "node:stream";
import { createGunzip, createGzip, gunzipSync } from "node:zlib";
import type pg from "pg";
import type { Config } from "./config.js";
import { unscramble } from "./secrets.js";

export const BACKUP_KIND = "family-buddy-backup";
const FORMAT = 1;
/** Who is signed in where: never backed up, and emptied by an import. */
const LEFT_OUT = new Set(["session", "verification", "password_resets"]);
/** Kept by "Erase everything": the admins who stay, and this server's own settings. */
const KEPT_BY_ERASE = new Set(["user", "account", "session", "settings"]);
const KEPT_SETTINGS = ["ai", "push_keys"];
/** Rows per piece of a table, and roughly the most bytes, so no piece gets huge. */
const ROWS_PER_PIECE = 200;
/** Tables holding files (photos, papers, chat files) are read a few rows at a time. */
const FILE_ROWS_PER_PIECE = 4;
const BYTES_PER_PIECE = 8_000_000;
/** The biggest backup file an import takes, how big it may be unpacked, and the biggest single part. */
export const MAX_BACKUP_BYTES = 4_000_000_000;
const MAX_UNPACKED_BYTES = 8_000_000_000;
const MAX_PART_BYTES = 1_000_000_000;

export class BackupError extends Error {
  constructor(public status: 400 | 409 | 422 | 502, message: string) {
    super(message);
  }
}

/** What a backup holds, shown before importing it. */
export type Summary = { grownUps: number; messages: number; papers: number; photos: number; lists: number | null };

type Manifest = {
  kind: string;
  format: number;
  made: string;
  summary: Summary;
  tables: Record<string, { columns: string[]; rows: number }>;
};

const NOT_A_BACKUP = "That isn't a Family Buddy backup file, or it's damaged. Pick the file from Download everything.";
const NEWER = "This backup was made by a newer Family Buddy. Update this one first, then import it.";
const BUSY = "A download of everything is still running. Wait for it to finish, then try again.";
export const NOT_EMPTY = "This Family Buddy already has a family in it. Erase everything first, then import.";

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** The tables in the database now, each with its columns in order. */
async function tablesNow(db: pg.Pool | pg.PoolClient): Promise<Map<string, { columns: string[]; files: boolean }>> {
  const { rows } = await db.query(
    `SELECT c.table_name, c.column_name, c.data_type FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE'
      ORDER BY c.table_name, c.ordinal_position`,
  );
  const tables = new Map<string, { columns: string[]; files: boolean }>();
  for (const r of rows) {
    const table = tables.get(r.table_name) ?? { columns: [], files: false };
    table.columns.push(r.column_name);
    if (r.data_type === "bytea") table.files = true;
    tables.set(r.table_name, table);
  }
  return tables;
}

/** Table names in an order where each comes after the tables it points to. */
async function inSafeOrder(db: pg.PoolClient, names: string[]): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT ch.relname AS child, pa.relname AS parent FROM pg_constraint k
       JOIN pg_class ch ON ch.oid = k.conrelid JOIN pg_class pa ON pa.oid = k.confrelid
       JOIN pg_namespace n ON n.oid = ch.relnamespace
      WHERE k.contype = 'f' AND n.nspname = current_schema()`,
  );
  const done: string[] = [];
  const visiting = new Set<string>();
  const visit = (name: string) => {
    if (done.includes(name) || visiting.has(name)) return;
    visiting.add(name);
    for (const r of rows) if (r.child === name && r.parent !== name) visit(r.parent);
    visiting.delete(name);
    if (names.includes(name)) done.push(name);
  };
  for (const name of [...names].sort()) visit(name);
  return done;
}

// ---- A plain .tar (the format every unzip tool knows), written and read here ----

function tarHeader(name: string, size: number, mtime: Date) {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, "utf8");
  h.write("0000644\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(size.toString(8).padStart(11, "0") + "\0", 124);
  h.write(Math.floor(mtime.getTime() / 1000).toString(8).padStart(11, "0") + "\0", 136);
  h.write("        ", 148);
  h.write("0", 156);
  h.write("ustar\0" + "00", 257);
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}

function* tarEntry(name: string, data: Buffer, mtime: Date) {
  if (Buffer.byteLength(name) > 100) throw new Error(`name too long for the backup: ${name}`);
  yield tarHeader(name, data.length, mtime);
  yield data;
  const pad = (512 - (data.length % 512)) % 512;
  if (pad) yield Buffer.alloc(pad);
}

/** A .tar of these files (for the checks, and anyone building a backup by hand). */
export function tarOf(files: [string, Buffer][], mtime = new Date()) {
  const parts: Buffer[] = [];
  for (const [name, data] of files) parts.push(...tarEntry(name, data, mtime));
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

function headerText(header: Buffer, from: number, length: number) {
  const raw = header.subarray(from, from + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end === -1 ? raw.length : end).toString("utf8");
}

/** One file's header: its name, size and kind ("0" a file, "5" a folder, "x"/"g" extra details). */
function parseHeader(header: Buffer) {
  const prefix = headerText(header, 345, 155);
  const name = (prefix ? prefix + "/" : "") + headerText(header, 0, 100);
  const size = parseInt(headerText(header, 124, 12).trim() || "0", 8);
  const type = String.fromCharCode(header[156] || 48);
  if (!Number.isFinite(size) || size < 0) throw new BackupError(422, NOT_A_BACKUP);
  return { name, size, type };
}

/** The files in a .tar held in memory: name -> bytes. */
export function readTar(tar: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let at = 0;
  while (at + 512 <= tar.length) {
    const header = tar.subarray(at, at + 512);
    if (header.every((b) => b === 0)) break;
    const { name, size, type } = parseHeader(header);
    if (at + 512 + size > tar.length) throw new BackupError(422, NOT_A_BACKUP);
    if (type === "0") files.set(name, tar.subarray(at + 512, at + 512 + size));
    else if (!["5", "x", "g"].includes(type)) throw new BackupError(422, NOT_A_BACKUP);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** Hands out exactly the bytes asked for from a stream of pieces. */
class ByteReader {
  private chunks: Buffer[] = [];
  private have = 0;
  private ended = false;
  constructor(private source: AsyncIterator<Buffer>) {}
  async read(n: number): Promise<Buffer | null> {
    while (this.have < n && !this.ended) {
      const next = await this.source.next();
      if (next.done) this.ended = true;
      else {
        this.chunks.push(next.value);
        this.have += next.value.length;
      }
    }
    if (this.have < n) return null;
    const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks, this.have);
    const rest = all.subarray(n);
    this.chunks = rest.length ? [rest] : [];
    this.have = rest.length;
    return all.subarray(0, n);
  }
}

/** The files in a .tar as it streams in, one at a time. */
export async function* tarEntries(source: AsyncIterable<Buffer>): AsyncGenerator<{ name: string; data: Buffer }> {
  const reader = new ByteReader(source[Symbol.asyncIterator]());
  for (;;) {
    const header = await reader.read(512);
    if (!header || header.every((b) => b === 0)) return;
    const { name, size, type } = parseHeader(header);
    if (size > MAX_PART_BYTES) throw new BackupError(422, NOT_A_BACKUP);
    const data = await reader.read(size);
    if (!data) throw new BackupError(422, NOT_A_BACKUP);
    const pad = (512 - (size % 512)) % 512;
    if (pad) await reader.read(pad);
    if (type === "0") yield { name, data };
    else if (!["5", "x", "g"].includes(type)) throw new BackupError(422, NOT_A_BACKUP);
  }
}

/** The bytes of a backup unzipped as they stream in. A plain .tar (some computers unzip downloads by themselves) passes as it is. */
export async function* unzipped(source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  const it = source[Symbol.asyncIterator]();
  const first = await it.next();
  if (first.done) return;
  async function* all() {
    yield first.value;
    for (;;) {
      const next = await it.next();
      if (next.done) return;
      yield next.value;
    }
  }
  if (first.value[0] !== 0x1f || first.value[1] !== 0x8b) return yield* all();
  const gunzip = createGunzip();
  pipeline(Readable.from(all()), gunzip, () => {});
  let total = 0;
  for await (const chunk of gunzip as AsyncIterable<Buffer>) {
    total += chunk.length;
    if (total > MAX_UNPACKED_BYTES) throw new BackupError(422, NOT_A_BACKUP);
    yield chunk;
  }
}

const README = (made: Date) => `Family Buddy backup, made ${made.toISOString()}

This file holds everything your family had on its Family Buddy server: accounts, chats,
photos, family papers, and Buddy's lists, notes, reminders and calendar.

Keep it somewhere private: anyone with this file can read your family's chats and papers.
(Passwords are stored the safe way, and saved AI keys and website logins stay scrambled.)

To bring your family to another Family Buddy: sign in there as the admin, open Me > Backup,
and choose "Import from a backup" (it shows on a Family Buddy with nobody in it yet).

Inside: backup.json says what's here; server/ holds the server's tables, one row per line;
buddy.tar.gz holds Buddy's own files.
`;

// ---- Making a backup ----

/**
 * Everything, as a stream of .tar.gz bytes. The server's tables are read as they were at one
 * moment, then Buddy's files: in that order, so nothing Buddy sends later is ever skipped.
 * Throws BackupError before anything is sent if Buddy can't hand over its part.
 * `onFinished` runs once the whole file has been sent.
 */
export async function makeBackup(pool: pg.Pool, config: Config, onFinished: () => void, now = new Date()) {
  const db = await pool.connect();
  let streaming = false;
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    // The first read fixes the moment every later read sees.
    const all = await tablesNow(db);
    const names = await inSafeOrder(db, [...all.keys()].filter((name) => !LEFT_OUT.has(name)));
    const manifest: Manifest = { kind: BACKUP_KIND, format: FORMAT, made: now.toISOString(), summary: null!, tables: {} };
    for (const name of names) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${quote(name)}`);
      manifest.tables[name] = { columns: all.get(name)!.columns, rows: rows[0].n };
    }
    const buddy = await buddysPart(config);
    const rowsOf = (name: string) => manifest.tables[name]?.rows ?? 0;
    manifest.summary = {
      grownUps: rowsOf("user"), messages: rowsOf("messages"), papers: rowsOf("papers"), photos: rowsOf("photos"),
      lists: listsIn(buddy),
    };
    streaming = true;
    // If anything goes wrong half-way, the download stops with an error rather than looking finished.
    const zipped = createGzip();
    pipeline(Readable.from(backupPieces(db, manifest, all, buddy, now)), zipped, (problem) => {
      if (!problem) onFinished();
    });
    return zipped;
  } finally {
    if (!streaming) {
      await db.query("ROLLBACK").catch(() => {});
      db.release();
    }
  }
}

async function buddysPart(config: Config): Promise<Buffer> {
  let res: Response;
  try {
    res = await fetch(`${config.botUrl}/backup`, {
      headers: { "x-worker-secret": config.workerSecret },
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new BackupError(502, "Buddy isn't answering, so the backup can't include its lists and notes. Try again in a minute.");
  }
  if (!res.ok) throw new BackupError(502, "Buddy couldn't pack its lists and notes. Try again in a minute.");
  return Buffer.from(await res.arrayBuffer());
}

/** How many lists are in Buddy's part, for the summary shown before importing. */
function listsIn(buddy: Buffer): number | null {
  try {
    const saved = readTar(gunzipSync(buddy)).get("lists.json");
    if (!saved) return 0;
    const lists = JSON.parse(saved.toString("utf8"));
    return Object.values(lists).filter((items) => Array.isArray(items) && items.length).length;
  } catch {
    return null;
  }
}

async function* backupPieces(
  db: pg.PoolClient,
  manifest: Manifest,
  all: Map<string, { columns: string[]; files: boolean }>,
  buddy: Buffer,
  now: Date,
) {
  try {
    // What's in it comes first, so the app can show it as soon as a file is picked.
    yield* tarEntry("README.txt", Buffer.from(README(now)), now);
    yield* tarEntry("backup.json", Buffer.from(JSON.stringify(manifest, null, 2)), now);
    for (const name of Object.keys(manifest.tables)) {
      const fetchSize = all.get(name)!.files ? FILE_ROWS_PER_PIECE : ROWS_PER_PIECE;
      await db.query(`DECLARE rows_out NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS r FROM ${quote(name)} t`);
      let lines: string[] = [];
      let bytes = 0;
      let piece = 0;
      const flush = function* () {
        if (!lines.length) return;
        piece++;
        const data = Buffer.from(lines.join("\n") + "\n");
        lines = [];
        bytes = 0;
        yield* tarEntry(`server/${name}/${String(piece).padStart(5, "0")}.jsonl`, data, now);
      };
      for (;;) {
        const { rows } = await db.query(`FETCH ${fetchSize} FROM rows_out`);
        for (const r of rows) {
          lines.push(r.r);
          bytes += r.r.length;
          if (lines.length >= ROWS_PER_PIECE || bytes >= BYTES_PER_PIECE) yield* flush();
        }
        if (rows.length < fetchSize) break;
      }
      yield* flush();
      await db.query(`CLOSE rows_out`);
    }
    yield* tarEntry("buddy.tar.gz", buddy, now);
    yield Buffer.alloc(1024);
  } finally {
    await db.query("ROLLBACK").catch(() => {});
    db.release();
  }
}

// ---- Is this Family Buddy empty? ----

/** Nobody but admins, no chats, no papers, and nothing of the family's in Buddy. */
export async function isEmpty(pool: pg.Pool, config: Config) {
  const { rows } = await pool.query(
    `SELECT (SELECT count(*) FROM "user" WHERE role IS DISTINCT FROM 'admin')
          + (SELECT count(*) FROM messages) + (SELECT count(*) FROM papers) AS n`,
  );
  if (Number(rows[0].n) > 0) return false;
  let res: Response;
  try {
    res = await fetch(`${config.botUrl}/backup/status`, {
      headers: { "x-worker-secret": config.workerSecret },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new BackupError(502, "Buddy isn't answering right now. Try again in a minute.");
  }
  if (!res.ok) throw new BackupError(502, "Buddy isn't answering right now. Try again in a minute.");
  return Boolean(((await res.json()) as { empty?: boolean }).empty);
}

// ---- Erasing everything ----

/**
 * Empty this Family Buddy: every account except the ones in `keep` (the admin), all chats,
 * photos, papers, and Buddy's files. This server's AI choice stays. All in one step: if Buddy
 * can't erase its part, nothing is erased.
 */
export async function eraseEverything(pool: pg.Pool, config: Config, keep: string[]) {
  const db = await pool.connect();
  try {
    const tables = await tablesNow(db);
    await db.query("BEGIN");
    try {
      await db.query(`SET LOCAL lock_timeout = '15s'`);
      const emptied = [...tables.keys()].filter((name) => !KEPT_BY_ERASE.has(name));
      if (emptied.length) await db.query(`TRUNCATE ${emptied.map(quote).join(", ")} RESTART IDENTITY CASCADE`);
      // Their sign-ins and passwords go with them.
      await db.query(`DELETE FROM "user" WHERE NOT (id = ANY($1))`, [keep]);
      await db.query(`DELETE FROM settings WHERE NOT (key = ANY($1))`, [KEPT_SETTINGS]);
      await askBuddy(config, "/erase", Buffer.alloc(0), "erase its lists and notes", "Nothing was erased.");
      await db.query("COMMIT");
    } catch (problem) {
      await db.query("ROLLBACK").catch(() => {});
      throw plainly(problem);
    }
  } finally {
    db.release();
  }
}

// ---- Importing a backup ----

/**
 * Bring a family in from a backup, read as it streams in. Only call this on an empty Family
 * Buddy (see isEmpty). All in one step, kept only if Buddy took its part too: if anything is
 * wrong, nothing changes and it can simply be tried again.
 */
export async function importBackup(pool: pg.Pool, config: Config, source: AsyncIterable<Buffer>) {
  const db = await pool.connect();
  let made = "";
  try {
    const now = await tablesNow(db);
    const ourAi = (await db.query(`SELECT value FROM settings WHERE key = 'ai'`)).rows[0]?.value ?? null;
    await db.query("BEGIN");
    try {
      await db.query(`SET LOCAL lock_timeout = '15s'`);
      await db.query(`TRUNCATE ${[...now.keys()].map(quote).join(", ")} RESTART IDENTITY CASCADE`);
      let manifest: Manifest | null = null;
      let buddy: Buffer | null = null;
      const counted = new Map<string, number>();
      for await (const { name, data } of tarEntries(unzipped(source))) {
        if (name === "README.txt") continue;
        if (name === "backup.json") {
          manifest = checkManifest(data, now);
          continue;
        }
        if (name === "buddy.tar.gz") {
          buddy = Buffer.from(data); // its own copy, so the rest of the stream isn't kept in memory
          continue;
        }
        const piece = /^server\/([^/]+)\/\d+\.jsonl$/.exec(name);
        const info = piece && manifest ? manifest.tables[piece[1]] : undefined;
        if (!piece || !info) throw new BackupError(422, NOT_A_BACKUP);
        if (LEFT_OUT.has(piece[1])) continue;
        const rows = rowsOf(data, info.columns);
        // Only the columns the backup has: newer columns get their usual starting value.
        const columns = info.columns.map(quote).join(", ");
        await db.query(
          `INSERT INTO ${quote(piece[1])} (${columns}) OVERRIDING SYSTEM VALUE
             SELECT ${columns} FROM json_populate_recordset(null::${quote(piece[1])}, $1::json)`,
          [JSON.stringify(rows)],
        );
        counted.set(piece[1], (counted.get(piece[1]) ?? 0) + rows.length);
      }
      if (!manifest || !buddy) throw new BackupError(422, NOT_A_BACKUP);
      for (const [name, info] of Object.entries(manifest.tables)) {
        if (!LEFT_OUT.has(name) && (counted.get(name) ?? 0) !== info.rows) throw new BackupError(422, NOT_A_BACKUP);
      }
      made = manifest.made;
      await restartCounters(db, now);
      // The backup's AI keys can't be read here (another DATA_KEY), but this server's can: keep ours.
      const theirAi = (await db.query(`SELECT value FROM settings WHERE key = 'ai'`)).rows[0]?.value ?? null;
      if (ourAi && aiReadable(ourAi, config) && !aiReadable(theirAi, config)) {
        await db.query(`INSERT INTO settings (key, value) VALUES ('ai', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [
          JSON.stringify(ourAi),
        ]);
      }
      // When the old server was last downloaded says nothing about this one.
      await db.query(`DELETE FROM settings WHERE key = 'last_backup'`);
      await askBuddy(config, "/import", buddy, "take its part of the backup", "Nothing was imported.");
      await db.query("COMMIT");
    } catch (problem) {
      await db.query("ROLLBACK").catch(() => {});
      throw plainly(problem);
    }
  } finally {
    db.release();
  }
  return { made, keysReadable: await keysReadable(pool, config) };
}

/** Turn a problem into something to tell the admin. */
function plainly(problem: unknown) {
  if (problem instanceof BackupError) return problem;
  // Waited too long for the tables: a download of everything still holds them.
  if ((problem as { code?: string })?.code === "55P03") return new BackupError(409, BUSY);
  // Anything else while reading the file (cut off, damaged, wrong kind of data) means a bad file.
  console.error("Backup file problem:", (problem as Error)?.message ?? problem);
  return new BackupError(422, NOT_A_BACKUP);
}

function checkManifest(data: Buffer, now: Map<string, { columns: string[] }>): Manifest {
  let manifest: Manifest;
  try {
    manifest = JSON.parse(data.toString("utf8"));
  } catch {
    throw new BackupError(422, NOT_A_BACKUP);
  }
  if (manifest?.kind !== BACKUP_KIND || !manifest.tables || typeof manifest.tables !== "object") {
    throw new BackupError(422, NOT_A_BACKUP);
  }
  if (manifest.format !== FORMAT) throw new BackupError(422, NEWER);
  for (const [name, info] of Object.entries(manifest.tables)) {
    if (!Array.isArray(info?.columns) || !info.columns.every((c) => typeof c === "string") || !Number.isInteger(info.rows)) {
      throw new BackupError(422, NOT_A_BACKUP);
    }
    if (LEFT_OUT.has(name)) continue;
    const columns = now.get(name)?.columns;
    if (!columns || !info.columns.every((c) => columns.includes(c))) throw new BackupError(422, NEWER);
  }
  return manifest;
}

function rowsOf(piece: Buffer, columns: string[]) {
  return piece
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      let row: unknown;
      try {
        row = JSON.parse(line);
      } catch {
        throw new BackupError(422, NOT_A_BACKUP);
      }
      if (!row || typeof row !== "object" || Array.isArray(row) || !Object.keys(row).every((k) => columns.includes(k))) {
        throw new BackupError(422, NOT_A_BACKUP);
      }
      return row;
    });
}

/** New rows carry on numbering after the imported ones. */
async function restartCounters(db: pg.PoolClient, tables: Map<string, { columns: string[] }>) {
  for (const [name, { columns }] of tables) {
    for (const column of columns) {
      const { rows } = await db.query(`SELECT pg_get_serial_sequence($1, $2) AS seq`, [quote(name), column]);
      if (!rows[0]?.seq) continue;
      await db.query(`SELECT setval($1, COALESCE((SELECT max(${quote(column)}) FROM ${quote(name)}), 0) + 1, false)`, [
        rows[0].seq,
      ]);
    }
  }
}

async function askBuddy(config: Config, path: string, body: Buffer, doing: string, nothing: string) {
  let res: Response;
  try {
    res = await fetch(`${config.botUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/gzip", "x-worker-secret": config.workerSecret },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(300_000),
    });
  } catch {
    throw new BackupError(502, `Buddy isn't answering. ${nothing} Try again in a minute.`);
  }
  if (!res.ok) {
    const said = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    throw new BackupError(502, `${said ?? `Buddy couldn't ${doing}.`} ${nothing}`);
  }
}

const readable = (scrambled: string, config: Config) => {
  if (!config.dataKey) return false;
  try {
    unscramble(scrambled, config.dataKey);
    return true;
  } catch {
    return false;
  }
};

function aiReadable(ai: { keys?: Record<string, unknown> } | null, config: Config) {
  const keys = Object.values(ai?.keys ?? {}).filter((k): k is string => typeof k === "string");
  return keys.every((k) => readable(k, config));
}

/** Can this server read the saved AI keys and website logins (the same DATA_KEY)? */
async function keysReadable(pool: pg.Pool, config: Config) {
  const ai = (await pool.query(`SELECT value FROM settings WHERE key = 'ai'`)).rows[0]?.value ?? null;
  const logins = (await pool.query(`SELECT password FROM logins`)).rows.map((r) => r.password as string);
  return aiReadable(ai, config) && logins.every((p) => readable(p, config));
}
