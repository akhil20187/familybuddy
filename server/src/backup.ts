// The family's backup file: "Download everything" and "Restore from a backup" in Me (admin only).
//
// One .tar.gz holds everything the family has on this server, so it can be kept safe or moved
// to another Family Buddy (a new server, another host, a computer at home):
//
//   README.txt            what this file is, in plain words
//   backup.json           when it was made, and which tables and columns it holds
//   server/<table>/<n>.jsonl  the server's tables (accounts, chats, photos, papers…), one row per line
//   buddy.tar.gz          Buddy's own files: lists, notes, reminders, calendar (see bot/backup.py)
//
// Any unzip tool can open it. Two things are never in it: who is signed in right now (everyone
// signs in again after a restore), and DATA_KEY, so saved AI keys and website logins stay
// scrambled; on a server with another DATA_KEY they need typing in again.
//
// A restore checks the whole file first, then replaces every table in one step that is only
// kept if Buddy took its part too. So it either all happens or nothing changes.
import { Readable, pipeline } from "node:stream";
import { gunzipSync, createGzip } from "node:zlib";
import type pg from "pg";
import type { Config } from "./config.js";
import { unscramble } from "./secrets.js";

export const BACKUP_KIND = "family-buddy-backup";
const FORMAT = 1;
/** Who is signed in where: never backed up, and emptied by a restore. */
const LEFT_OUT = new Set(["session", "verification"]);
/** Rows per piece of a table, and roughly the most bytes, so no piece gets huge. */
const ROWS_PER_PIECE = 200;
const BYTES_PER_PIECE = 8_000_000;
/** The biggest backup file a restore takes, and how big it may be unpacked. */
export const MAX_BACKUP_BYTES = 1_000_000_000;
const MAX_UNPACKED_BYTES = 4_000_000_000;

export class BackupError extends Error {
  constructor(public status: 400 | 422 | 502, message: string) {
    super(message);
  }
}

type Manifest = {
  kind: string;
  format: number;
  made: string;
  tables: Record<string, { columns: string[]; rows: number; pieces: number }>;
};

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** The tables in the database now, each with its columns in order. */
async function tablesNow(db: pg.Pool | pg.PoolClient): Promise<Map<string, string[]>> {
  const { rows } = await db.query(
    `SELECT c.table_name, c.column_name FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE'
      ORDER BY c.table_name, c.ordinal_position`,
  );
  const tables = new Map<string, string[]>();
  for (const r of rows) tables.set(r.table_name, [...(tables.get(r.table_name) ?? []), r.column_name]);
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

/** The files in a .tar: name -> bytes (views into the same memory, not copies). */
export function readTar(tar: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let at = 0;
  const text = (from: number, length: number) => {
    const raw = tar.subarray(from, from + length);
    const end = raw.indexOf(0);
    return raw.subarray(0, end === -1 ? raw.length : end).toString("utf8");
  };
  while (at + 512 <= tar.length) {
    const header = tar.subarray(at, at + 512);
    if (header.every((b) => b === 0)) break;
    const prefix = text(at + 345, 155);
    const name = (prefix ? prefix + "/" : "") + text(at, 100);
    const size = parseInt(text(at + 124, 12).trim() || "0", 8);
    const type = String.fromCharCode(header[156] || 48);
    if (!Number.isFinite(size) || size < 0 || at + 512 + size > tar.length) throw new BackupError(422, NOT_A_BACKUP);
    if (type === "0") files.set(name, tar.subarray(at + 512, at + 512 + size));
    else if (!["5", "x", "g"].includes(type)) throw new BackupError(422, NOT_A_BACKUP);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

const NOT_A_BACKUP = "That isn't a Family Buddy backup file, or it's damaged. Pick the file from Download everything.";
const NEWER = "This backup was made by a newer Family Buddy. Update this one first, then restore it.";

const README = (made: Date) => `Family Buddy backup, made ${made.toISOString()}

This file holds everything your family had on its Family Buddy server: accounts, chats,
photos, family papers, and Buddy's lists, notes, reminders and calendar.

Keep it somewhere private: anyone with this file can read your family's chats and papers.
(Passwords are stored the safe way, and saved AI keys and website logins stay scrambled.)

To put it back, or to move to another Family Buddy: sign in there as the admin, open
Me > Backup, and choose "Restore from a backup".

Inside: backup.json says what's here; server/ holds the server's tables, one row per line;
buddy.tar.gz holds Buddy's own files.
`;

// ---- Making a backup ----

/**
 * The whole backup, as a stream of .tar.gz bytes. The server's tables are read as they were at
 * one moment, then Buddy's files: in that order, so nothing Buddy sends later is ever skipped.
 * Throws BackupError before anything is sent if Buddy can't hand over its part.
 */
export async function makeBackup(pool: pg.Pool, config: Config, now = new Date()) {
  const db = await pool.connect();
  let streaming = false;
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    // The first read fixes the moment every later read sees.
    const tables = [...(await tablesNow(db))].filter(([name]) => !LEFT_OUT.has(name));
    const buddy = await buddysPart(config);
    streaming = true;
    // If anything goes wrong half-way, the download stops with an error rather than looking finished.
    const zipped = createGzip();
    pipeline(Readable.from(backupPieces(db, tables, buddy, now)), zipped, () => {});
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

async function* backupPieces(db: pg.PoolClient, tables: [string, string[]][], buddy: Buffer, now: Date) {
  try {
    yield* tarEntry("README.txt", Buffer.from(README(now)), now);
    const manifest: Manifest = { kind: BACKUP_KIND, format: FORMAT, made: now.toISOString(), tables: {} };
    for (const [name, columns] of tables) {
      const info = (manifest.tables[name] = { columns, rows: 0, pieces: 0 });
      await db.query(`DECLARE rows_out NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS r FROM ${quote(name)} t`);
      let lines: string[] = [];
      let bytes = 0;
      const flush = () => {
        if (!lines.length) return;
        info.pieces++;
        const piece = Buffer.from(lines.join("\n") + "\n");
        lines = [];
        bytes = 0;
        return piece;
      };
      for (;;) {
        const { rows } = await db.query(`FETCH ${ROWS_PER_PIECE} FROM rows_out`);
        for (const r of rows) {
          lines.push(r.r);
          bytes += r.r.length;
          info.rows++;
          if (lines.length >= ROWS_PER_PIECE || bytes >= BYTES_PER_PIECE) {
            const piece = flush()!;
            yield* tarEntry(`server/${name}/${String(info.pieces).padStart(5, "0")}.jsonl`, piece, now);
          }
        }
        if (rows.length < ROWS_PER_PIECE) break;
      }
      const last = flush();
      if (last) yield* tarEntry(`server/${name}/${String(info.pieces).padStart(5, "0")}.jsonl`, last, now);
      await db.query(`CLOSE rows_out`);
    }
    yield* tarEntry("backup.json", Buffer.from(JSON.stringify(manifest, null, 2)), now);
    yield* tarEntry("buddy.tar.gz", buddy, now);
    yield Buffer.alloc(1024);
  } finally {
    await db.query("ROLLBACK").catch(() => {});
    db.release();
  }
}

// ---- Restoring a backup ----

/** Open a backup file and check all of it, without changing anything. */
export function openBackup(file: Buffer) {
  // Usually zipped; some computers unzip a download by themselves, so a plain .tar is fine too.
  let tar = file;
  if (file[0] === 0x1f && file[1] === 0x8b) {
    try {
      tar = gunzipSync(file, { maxOutputLength: MAX_UNPACKED_BYTES });
    } catch {
      throw new BackupError(422, NOT_A_BACKUP);
    }
  }
  const files = readTar(tar);
  let manifest: Manifest;
  try {
    manifest = JSON.parse(files.get("backup.json")?.toString("utf8") ?? "");
  } catch {
    throw new BackupError(422, NOT_A_BACKUP);
  }
  if (manifest?.kind !== BACKUP_KIND || typeof manifest.tables !== "object" || !files.has("buddy.tar.gz")) {
    throw new BackupError(422, NOT_A_BACKUP);
  }
  if (manifest.format !== FORMAT) throw new BackupError(422, NEWER);
  const rows = new Map<string, Record<string, unknown>[][]>();
  for (const [name, info] of Object.entries(manifest.tables)) {
    if (!Array.isArray(info?.columns) || !info.columns.every((c) => typeof c === "string")) throw new BackupError(422, NOT_A_BACKUP);
    const pieces: Record<string, unknown>[][] = [];
    for (let n = 1; n <= Number(info.pieces) || 0; n++) {
      const piece = files.get(`server/${name}/${String(n).padStart(5, "0")}.jsonl`);
      if (!piece) throw new BackupError(422, NOT_A_BACKUP);
      const parsed = piece.toString("utf8").split("\n").filter(Boolean).map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          throw new BackupError(422, NOT_A_BACKUP);
        }
      });
      for (const row of parsed) {
        if (!row || typeof row !== "object" || Array.isArray(row) || !Object.keys(row).every((k) => info.columns.includes(k))) {
          throw new BackupError(422, NOT_A_BACKUP);
        }
      }
      pieces.push(parsed);
    }
    if (pieces.reduce((n, p) => n + p.length, 0) !== info.rows) throw new BackupError(422, NOT_A_BACKUP);
    rows.set(name, pieces);
  }
  return { manifest, rows, buddy: files.get("buddy.tar.gz")! };
}

/**
 * Replace everything on this server (and Buddy's files) with what's in a backup. All or nothing:
 * the tables are replaced in one step, kept only if Buddy took its part too.
 */
export async function restoreBackup(pool: pg.Pool, config: Config, file: Buffer) {
  const backup = openBackup(file);
  const db = await pool.connect();
  try {
    const now = await tablesNow(db);
    for (const [name, info] of Object.entries(backup.manifest.tables)) {
      if (LEFT_OUT.has(name)) continue;
      const columns = now.get(name);
      if (!columns || !info.columns.every((c) => columns.includes(c))) throw new BackupError(422, NEWER);
    }
    await db.query("BEGIN");
    try {
      await db.query(`TRUNCATE ${[...now.keys()].map(quote).join(", ")} RESTART IDENTITY CASCADE`);
      const order = await inSafeOrder(db, [...backup.rows.keys()].filter((name) => !LEFT_OUT.has(name)));
      for (const name of order) {
        // Only the columns the backup has: newer columns get their usual starting value.
        const columns = backup.manifest.tables[name].columns.map(quote).join(", ");
        for (const piece of backup.rows.get(name)!) {
          await db.query(
            `INSERT INTO ${quote(name)} (${columns}) OVERRIDING SYSTEM VALUE
               SELECT ${columns} FROM json_populate_recordset(null::${quote(name)}, $1::json)`,
            [JSON.stringify(piece)],
          );
        }
      }
      await restartCounters(db, now);
      await handToBuddy(config, backup.buddy);
      await db.query("COMMIT");
    } catch (problem) {
      await db.query("ROLLBACK").catch(() => {});
      throw problem;
    }
  } finally {
    db.release();
  }
  return { made: backup.manifest.made, keysReadable: await keysReadable(pool, config) };
}

/** New rows carry on numbering after the restored ones. */
async function restartCounters(db: pg.PoolClient, tables: Map<string, string[]>) {
  for (const [name, columns] of tables) {
    for (const column of columns) {
      const { rows } = await db.query(`SELECT pg_get_serial_sequence($1, $2) AS seq`, [quote(name), column]);
      if (!rows[0]?.seq) continue;
      await db.query(
        `SELECT setval($1, COALESCE((SELECT max(${quote(column)}) FROM ${quote(name)}), 0) + 1, false)`,
        [rows[0].seq],
      );
    }
  }
}

async function handToBuddy(config: Config, part: Buffer) {
  let res: Response;
  try {
    res = await fetch(`${config.botUrl}/restore`, {
      method: "POST",
      headers: { "content-type": "application/gzip", "x-worker-secret": config.workerSecret },
      body: new Uint8Array(part),
      signal: AbortSignal.timeout(300_000),
    });
  } catch {
    throw new BackupError(502, "Buddy isn't answering, so nothing was restored. Try again in a minute.");
  }
  if (!res.ok) {
    const said = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    throw new BackupError(502, `${said ?? "Buddy couldn't take its part of the backup."} Nothing was restored.`);
  }
}

/** Can this server read the AI keys and website logins in the backup (the same DATA_KEY)? */
async function keysReadable(pool: pg.Pool, config: Config) {
  const ai = (await pool.query(`SELECT value FROM settings WHERE key = 'ai'`)).rows[0]?.value;
  const scrambled: string[] = Object.values(ai?.keys ?? {}).filter((k): k is string => typeof k === "string");
  scrambled.push(...(await pool.query(`SELECT password FROM logins`)).rows.map((r) => r.password));
  if (!scrambled.length) return true;
  if (!config.dataKey) return false;
  return scrambled.every((s) => {
    try {
      unscramble(s, config.dataKey!);
      return true;
    } catch {
      return false;
    }
  });
}
