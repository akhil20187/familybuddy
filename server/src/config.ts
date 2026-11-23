// Settings, read once from .env. Secrets never leave the server.

export type Config = {
  databaseUrl: string;
  adminUsername: string;
  adminPassword: string;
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
};

function need(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is missing from .env. See .env.example.`);
  return value;
}

export function readConfig(env = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  const publicUrl = env.PUBLIC_URL ?? `http://localhost:${port}`;
  return {
    databaseUrl: need(env, "DATABASE_URL"),
    adminUsername: need(env, "ADMIN_USERNAME").toLowerCase(),
    adminPassword: need(env, "ADMIN_PASSWORD"),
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
  };
}
