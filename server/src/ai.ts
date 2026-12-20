// The AI model the admin picks in the app, and handing it to Buddy.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Config } from "./config.js";
import { checkKey } from "./keyCheck.js";
import { lastFour, scramble, unscramble } from "./secrets.js";

export const PROVIDERS = ["claude", "openai", "google", "openrouter", "sarvam", "local"] as const;
export type Provider = (typeof PROVIDERS)[number];
const NEEDS_KEY: Record<Provider, boolean> = { claude: true, openai: true, google: true, openrouter: true, sarvam: true, local: false };
/** The services whose saved keys the AI screen shows (the last four letters only). */
const KEYED = PROVIDERS.filter((p) => NEEDS_KEY[p]);

type Stored = {
  version: string;
  provider: Provider;
  model: string;
  /** Who reads uploaded files: the chat model ("same") or Claude. */
  fileProvider?: "same" | "claude";
  /** What turns the Speak button's audio into text: the browser's own, or Sarvam (needs its key). */
  voice?: "browser" | "sarvam";
  /** How hard the model thinks before answering; "" means the model's own default. */
  effort?: Effort;
  /** Scrambled keys, one per service. */
  keys: Partial<Record<Provider, string>>;
};

export const EFFORTS = ["", "low", "medium", "high"] as const;
export type Effort = (typeof EFFORTS)[number];

export class AiSettingsError extends Error {
  /** problem: which way a key failed its check, so the app can say it simply (see keyCheck.ts). */
  constructor(public status: 400 | 502 | 503, message: string, public problem?: "wrong_key" | "no_credit" | "unreachable") {
    super(message);
  }
}

const SERVICE_NAMES: Record<Provider, string> = { claude: "Claude", openai: "OpenAI", google: "Gemini", openrouter: "OpenRouter", sarvam: "Sarvam", local: "the local model" };

async function load(pool: pg.Pool): Promise<Stored | null> {
  const { rows } = await pool.query(`SELECT value FROM settings WHERE key = 'ai'`);
  return rows[0]?.value ?? null;
}

/** What the admin's AI screen shows. Never the keys themselves. */
export async function aiForScreen(pool: pg.Pool, config: Config) {
  const stored = await load(pool);
  const keys: Record<string, string | null> = Object.fromEntries(KEYED.map((p) => [p, null]));
  for (const p of KEYED) {
    const scrambled = stored?.keys[p];
    if (scrambled && config.dataKey) {
      try {
        keys[p] = lastFour(unscramble(scrambled, config.dataKey));
      } catch {
        keys[p] = "saved (can't be read with this DATA_KEY)";
      }
    }
  }
  return {
    provider: stored?.provider ?? null,
    model: stored?.model ?? "",
    fileProvider: stored?.fileProvider ?? "same",
    voice: stored?.voice ?? "browser",
    effort: stored?.effort ?? "",
    keys,
    ready: Boolean(config.dataKey),
  };
}

export async function saveAi(
  pool: pg.Pool,
  config: Config,
  input: {
    provider?: unknown; model?: unknown; key?: unknown; file_provider?: unknown; file_key?: unknown;
    voice?: unknown; voice_key?: unknown; effort?: unknown;
  },
) {
  if (!config.dataKey) {
    throw new AiSettingsError(503, "DATA_KEY is missing from the server's .env, so keys can't be stored safely.");
  }
  const provider = String(input.provider ?? "") as Provider;
  if (!PROVIDERS.includes(provider)) throw new AiSettingsError(400, "Pick Claude, OpenAI, Google Gemini, OpenRouter, Sarvam or the local model.");
  const model = String(input.model ?? "").trim().slice(0, 100);
  const key = String(input.key ?? "").trim();
  const stored = (await load(pool)) ?? { version: "", provider, model: "", keys: {} };
  if (key && config.checkAiKeys) {
    // A new key is tried with its service first, and only saved if it works.
    const name = SERVICE_NAMES[provider];
    const result = await checkKey(provider, key, config.aiServiceUrls);
    if (result === "wrong_key") throw new AiSettingsError(400, `${name} didn't accept this key.`, result);
    if (result === "no_credit") throw new AiSettingsError(400, `No credit on your ${name} account.`, result);
    if (result === "unreachable") throw new AiSettingsError(502, `Couldn't connect to ${name}.`, result);
  }
  if (key) stored.keys[provider] = scramble(key, config.dataKey);
  if (NEEDS_KEY[provider] && !stored.keys[provider]) {
    throw new AiSettingsError(400, "Paste the key for this service first.");
  }
  const fileProvider = input.file_provider === "claude" ? "claude" : "same";
  const fileKey = String(input.file_key ?? "").trim();
  if (fileKey) stored.keys.claude = scramble(fileKey, config.dataKey);
  if (fileProvider === "claude" && !stored.keys.claude) {
    throw new AiSettingsError(400, "Paste your Claude key to have Claude read uploaded files.");
  }
  // The Speak button: Sarvam needs its key (the same key Sarvam chat uses).
  const voice = input.voice === "sarvam" ? "sarvam" : input.voice === "browser" ? "browser" : (stored.voice ?? "browser");
  const voiceKey = String(input.voice_key ?? "").trim();
  if (voiceKey) stored.keys.sarvam = scramble(voiceKey, config.dataKey);
  if (voice === "sarvam" && !stored.keys.sarvam) {
    throw new AiSettingsError(400, "Paste your Sarvam key to use Sarvam for the Speak button.");
  }
  // Left out of the request means keep what was picked before.
  const effort = input.effort === undefined ? (stored.effort ?? "") : String(input.effort) as Effort;
  if (!EFFORTS.includes(effort)) throw new AiSettingsError(400, "Pick low, medium or high thinking, or the default.");
  const next: Stored = { version: randomUUID(), provider, model, fileProvider, voice, effort, keys: stored.keys };
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('ai', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
    [JSON.stringify(next)],
  );
  await pushToBot(pool, config).catch(() => {
    // Buddy isn't running right now; it gets the choice when it is (see syncAi).
  });
}

/** Hand the current choice, with the real key, to Buddy over the private door. */
async function pushToBot(pool: pg.Pool, config: Config) {
  const stored = await load(pool);
  if (!stored || !config.dataKey) return;
  const scrambled = stored.keys[stored.provider];
  const res = await fetch(`${config.botUrl}/ai`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-worker-secret": config.workerSecret },
    body: JSON.stringify({
      version: stored.version,
      provider: stored.provider,
      model: stored.model,
      effort: stored.effort ?? "",
      key: scrambled ? unscramble(scrambled, config.dataKey) : "",
      // Claude's key goes along only when Claude reads uploaded files.
      file_provider: stored.fileProvider ?? "same",
      file_key: stored.fileProvider === "claude" && stored.keys.claude ? unscramble(stored.keys.claude, config.dataKey) : "",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`bot answered ${res.status}`);
}

/** If Buddy restarted and forgot the choice, hand it over again. */
export async function syncAi(pool: pg.Pool, config: Config) {
  const stored = await load(pool);
  if (!stored) return;
  const res = await fetch(`${config.botUrl}/health`, { signal: AbortSignal.timeout(5_000) });
  const health = (await res.json()) as { ai_version?: string | null };
  if (health.ai_version !== stored.version) await pushToBot(pool, config);
}

/** The Sarvam key for the Speak button, when Sarvam is chosen for it; otherwise null. */
export async function voiceKey(pool: pg.Pool, config: Config): Promise<string | null> {
  const stored = await load(pool);
  if (stored?.voice !== "sarvam" || !stored.keys.sarvam || !config.dataKey) return null;
  try {
    return unscramble(stored.keys.sarvam, config.dataKey);
  } catch {
    return null;
  }
}
