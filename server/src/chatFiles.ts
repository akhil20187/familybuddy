// Files Buddy sends into app chats (see bot/chat_files.py for Buddy's side).
//
// Buddy puts a file in its outbox; pollOutbox (bot.ts) fetches the bytes over the private door,
// checks them again here, keeps them in chat_files next to the message, then tells Buddy to
// forget its copy. A Family paper is never copied: the message only links to it (paper_id).
import { BotUnreachable } from "./bot.js";
import type { Config } from "./config.js";

export const MAX_FILE_BYTES = 25_000_000;
export const NOT_DELIVERED = "That file couldn't be delivered. Please ask Buddy again.";
export const NO_PAPERS_FOR_KIDS = "Buddy can't share family papers here.";
export const PAPER_GONE = "That paper isn't saved any more.";

const OFFICE: Record<string, [string, string]> = {
  xlsx: ["xl/", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  docx: ["word/", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  pptx: ["ppt/", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
};
const OLD_OFFICE: Record<string, string> = {
  xls: "application/vnd.ms-excel",
  doc: "application/msword",
  ppt: "application/vnd.ms-powerpoint",
};
const TEXT: Record<string, string> = { csv: "text/csv", txt: "text/plain" };

const startsWith = (bytes: Uint8Array, ...want: number[]) => want.every((b, i) => bytes[i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));

/** The file's type, read from its own bytes (and its name only where the bytes can't tell). Null if not allowed. */
export function fileKind(bytes: Uint8Array, filename: string): string | null {
  const ext = (filename.split(".").pop() ?? "").toLowerCase();
  if (startsWith(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (startsWith(bytes, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") return "image/gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
  if (ascii(bytes, 0, 5) === "%PDF-") return "application/pdf";
  if (startsWith(bytes, 0x1a, 0x45, 0xdf, 0xa3)) return "video/webm";
  if (ascii(bytes, 4, 8) === "ftyp") return ascii(bytes, 8, 10) === "qt" ? "video/quicktime" : "video/mp4";
  // Office files are zips; Buddy checked the inside, and the server serves them as downloads only.
  if (startsWith(bytes, 0x50, 0x4b, 0x03, 0x04) && OFFICE[ext]) return OFFICE[ext][1];
  if (startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1) && OLD_OFFICE[ext]) return OLD_OFFICE[ext];
  if (TEXT[ext] && !bytes.slice(0, 4096).includes(0)) return TEXT[ext];
  return null;
}

/** Shown in the browser (pictures, videos, PDFs) or saved as a download (everything else). */
export const showsInline = (mime: string) => /^(image|video)\//.test(mime) || mime === "application/pdf";

export const safeFileName = (name: string) => String(name).replace(/[^\w.\- ()]/g, "_").slice(-120) || "file";

/** Headers for sending a file to the browser. Pictures, videos and PDFs open in the browser; the rest download.
 *  Everything but a PDF is sandboxed, so it can never run as a page; Chrome's PDF viewer won't open under that,
 *  and a PDF is never treated as a page anyway (nosniff, its own type), as with Family papers. */
export function fileHeaders(mime: string, filename: string): Record<string, string> {
  return {
    "content-type": mime,
    "content-disposition": `${showsInline(mime) ? "inline" : "attachment"}; filename="${safeFileName(filename)}"`,
    "x-content-type-options": "nosniff",
    ...(mime === "application/pdf" ? {} : { "content-security-policy": "sandbox" }),
    "cache-control": "private, no-store",
  };
}

/** Fetch a waiting file from Buddy and check it. Null if Buddy no longer has it or it isn't allowed.
 *  Any other trouble (Buddy restarting, a timeout) throws BotUnreachable, so the poll tries again later. */
export async function fetchFromBuddy(config: Config, outboxId: number, name: string) {
  let res: Response;
  try {
    res = await fetch(`${config.botUrl}/outbox/${outboxId}/file`, {
      headers: { "x-worker-secret": config.workerSecret },
      signal: AbortSignal.timeout(60_000),
    });
  } catch (problem) {
    throw new BotUnreachable(String(problem));
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new BotUnreachable(`bot answered ${res.status} for a file`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) return null;
  const mime = fileKind(bytes, name);
  return mime ? { bytes, mime } : null;
}

/** Tell Buddy the server has the file now, so it can delete its copy. */
export async function buddyCanForget(config: Config, outboxId: number) {
  await fetch(`${config.botUrl}/outbox/${outboxId}/file/done`, {
    method: "POST",
    headers: { "x-worker-secret": config.workerSecret },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}

/** The `file` part of a message for the app, from a row that joined chat_files and papers. */
export function fileOfMessage(r: any) {
  const url = `/api/chats/${r.thread_id}/messages/${r.id}/file`;
  if (r.file_name) return { name: r.file_name, mime: r.file_mime, size: r.file_size, url };
  if (r.file_removed) return { name: "File", mime: "", size: 0, url, removed: true as const };
  if (r.paper_id != null) {
    if (r.paper_title == null) return { name: "Family paper", mime: "", size: 0, url, removed: true as const };
    return { name: r.paper_title, mime: r.paper_mime, size: r.paper_size, url };
  }
  return undefined;
}

/** The columns fileOfMessage needs; use with `FROM messages m` and FILE_JOINS. */
export const FILE_COLUMNS = `f.filename AS file_name, f.mime AS file_mime, f.size AS file_size,
  p.title AS paper_title, p.mime AS paper_mime, octet_length(p.data) AS paper_size`;
export const FILE_JOINS = `LEFT JOIN chat_files f ON f.message_id = m.id LEFT JOIN papers p ON p.id = m.paper_id`;
