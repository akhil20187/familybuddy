// Scrambling keys before they go in the database (AES-256-GCM, with DATA_KEY from .env).
// Without DATA_KEY the database holds only scrambled text that can't be read back.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function keyBytes(dataKey: string) {
  const key = Buffer.from(dataKey, "hex");
  if (key.length !== 32) throw new Error("DATA_KEY must be 64 hex characters. Make one with: openssl rand -hex 32");
  return key;
}

export function scramble(text: string, dataKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(dataKey), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

export function unscramble(stored: string, dataKey: string) {
  const [version, iv, tag, data] = stored.split(":");
  if (version !== "v1") throw new Error("unknown scrambled format");
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(dataKey), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

/** What the app may show of a key: only its last four characters. */
export function lastFour(key: string) {
  return "…" + key.slice(-4);
}
