// Looking inside a backup file on this device, before anything is sent to the server: is it a
// Family Buddy backup, when was it made, and what's in it (see server/src/backup.ts)?
// The server writes "backup.json" near the start of the file, so only the first bit is read.

export type BackupSummary = {
  made: string;
  grownUps: number;
  messages: number;
  papers: number;
  photos: number;
  lists: number | null;
};

const NOT_A_BACKUP = "That isn't a Family Buddy backup file. Pick the file you got from Download everything.";
const MOST_TO_READ = 4_000_000;

/** The summary of a backup file, or an error in plain words if it isn't one. */
export async function lookInside(file: Blob): Promise<BackupSummary> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const zipped = head[0] === 0x1f && head[1] === 0x8b;
  if (zipped && typeof DecompressionStream === "undefined") {
    throw new Error("This browser can't look inside the file. Try Chrome, or a newer Safari.");
  }
  const stream = zipped ? file.stream().pipeThrough(new DecompressionStream("gzip")) : file.stream();
  const reader = stream.getReader();
  let bytes = new Uint8Array(0);
  try {
    for (;;) {
      const found = findManifest(bytes);
      if (found === "missing" || bytes.length > MOST_TO_READ) throw new Error(NOT_A_BACKUP);
      if (found) return found;
      const next = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (next.done || !next.value) throw new Error(NOT_A_BACKUP);
      const joined = new Uint8Array(bytes.length + next.value.length);
      joined.set(bytes);
      joined.set(next.value, bytes.length);
      bytes = joined;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** The summary once backup.json has arrived; null if more is needed; "missing" if it isn't where it should be. */
function findManifest(tar: Uint8Array): BackupSummary | null | "missing" {
  const text = (from: number, length: number) => {
    const raw = tar.subarray(from, from + length);
    const end = raw.indexOf(0);
    return new TextDecoder().decode(end === -1 ? raw : raw.subarray(0, end));
  };
  let at = 0;
  // README.txt, then backup.json: only the first couple of files are looked at.
  for (let n = 0; n < 3; n++) {
    if (at + 512 > tar.length) return null;
    const name = text(at, 100);
    const size = parseInt(text(at + 124, 12).trim() || "0", 8);
    if (!name || !Number.isFinite(size)) return "missing";
    if (at + 512 + size > tar.length) return null;
    if (name === "backup.json") {
      let manifest: any;
      try {
        manifest = JSON.parse(new TextDecoder().decode(tar.subarray(at + 512, at + 512 + size)));
      } catch {
        return "missing";
      }
      if (manifest?.kind !== "family-buddy-backup" || !manifest.summary) return "missing";
      return { made: String(manifest.made), ...manifest.summary };
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return "missing";
}
