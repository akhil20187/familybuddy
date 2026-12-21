// Settings, read once from .env. Secrets never leave the server.

export type Config = {
  databaseUrl: string;
  adminUsername: string;
  /** Empty when the admin chooses their own password from a one-time sign-in link (adminSetupCode). */
  adminPassword: string | undefined;
  /**
   * A long secret for the admin's one-time sign-in link, PUBLIC_URL/setup/<code>. Used once, to
   * choose the admin's password; after that the link no longer works. Set by the hosted sign-up.
   */
  adminSetupCode: string | undefined;
  authSecret: string;
  botUrl: string;
  /** Sarvam's speech-to-text service (the Speak button). */
  sarvamUrl: string;
  workerSecret: string;
  /** Where the app's screens are opened from (used in invite links and to allow sign-in from there). */
  appOrigin: string;
  /** This server's own address. */
  publicUrl: string;
  port: number;
  botTimeoutMs: number;
  /** Folder with the built web app, served at / when set. */
  appDist: string | undefined;
  /** 64 hex characters, used to scramble AI keys in the database. */
  dataKey: string | undefined;
  /**
   * The family's name, typed on the hosted sign-up ("The Raos"). Saved once, the first time the
   * server starts, as the name the app shows ("Raos Buddy"); after that the family changes it in Me.
   */
  familyName: string | undefined;
  /** Try a new AI key with its service before saving it (see keyCheck.ts). Off in the server's own tests. */
  checkAiKeys: boolean;
  /** For the server's own tests: pretend AI services to try keys with. */
  aiServiceUrls?: Partial<Record<"claude" | "openai" | "google" | "openrouter" | "sarvam" | "local", string>>;
};

function need(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is missing from .env. See .env.example.`);
  return value;
}

export function readConfig(env = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  const publicUrl = env.PUBLIC_URL ?? `http://localhost:${port}`;
  const adminSetupCode = env.ADMIN_SETUP_CODE?.trim() || undefined;
  if (adminSetupCode && adminSetupCode.length < 32) {
    throw new Error("ADMIN_SETUP_CODE must be at least 32 characters. Make one with: openssl rand -hex 32");
  }
  return {
    databaseUrl: need(env, "DATABASE_URL"),
    adminUsername: need(env, "ADMIN_USERNAME").toLowerCase(),
    // With a one-time sign-in link, the admin picks their password there instead.
    adminPassword: adminSetupCode ? env.ADMIN_PASSWORD?.trim() || undefined : need(env, "ADMIN_PASSWORD"),
    adminSetupCode,
    authSecret: need(env, "AUTH_SECRET"),
    botUrl: env.BOT_URL ?? "http://127.0.0.1:8787",
    sarvamUrl: env.SARVAM_URL ?? "https://api.sarvam.ai",
    workerSecret: need(env, "WORKER_SECRET"),
    appOrigin: env.APP_ORIGIN ?? publicUrl,
    publicUrl,
    port,
    botTimeoutMs: 120_000,
    appDist: env.APP_DIST ?? "../app/dist",
    dataKey: env.DATA_KEY?.trim() || undefined,
    familyName: env.FAMILY_NAME?.trim() || undefined,
    checkAiKeys: true,
  };
}
