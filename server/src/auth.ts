// Sign-in, using Better Auth. People sign in with a username and password.
// Nobody can sign up by themselves: accounts are made only through an invite (see invites.ts).
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { username } from "better-auth/plugins";
import { randomBytes } from "node:crypto";
import type pg from "pg";
import type { Config } from "./config.js";

const YEAR = 60 * 60 * 24 * 365;

export function makeAuth(pool: pg.Pool, config: Config) {
  return betterAuth({
    database: pool,
    secret: config.authSecret,
    baseURL: config.publicUrl,
    trustedOrigins: [config.appOrigin, config.publicUrl],
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    // Stay signed in for a year; every day of use pushes that back.
    session: { expiresIn: YEAR, updateAge: 60 * 60 * 24 },
    user: {
      additionalFields: {
        role: { type: "string" as const, defaultValue: "member", input: false },
      },
    },
    plugins: [username({ minUsernameLength: 3, maxUsernameLength: 20 })],
    // Slow down password guessing: at most 5 sign-in tries a minute from one address.
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      storage: "memory",
      customRules: { "/sign-in/username": { window: 60, max: 5 }, "/change-password": { window: 60, max: 5 } },
    },
    advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"] } },
  });
}

export type Auth = ReturnType<typeof makeAuth>;

/** Create or update Better Auth's own tables. */
export async function migrateAuth(auth: Auth) {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
}

/** Every account has a hidden email, because Better Auth needs one. Nobody ever sees it. */
export function hiddenEmail(name: string) {
  return `${name}@familybuddy.local`;
}

/** Give an account a new password (it stays signed in elsewhere). */
export async function setPassword(auth: Auth, pool: pg.Pool, userId: string, password: string) {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);
  await pool.query(`UPDATE account SET password = $1 WHERE "userId" = $2 AND "providerId" = 'credential'`, [hash, userId]);
}

/**
 * Make sure the admin from .env exists, with the password from .env. Without ADMIN_PASSWORD (a
 * one-time sign-in link is used instead, see setup.ts) the admin starts with a long random
 * password nobody knows, and a password they chose later is left alone.
 */
export async function ensureAdmin(auth: Auth, pool: pg.Pool, config: Config) {
  const found = await pool.query(`SELECT id FROM "user" WHERE username = $1`, [config.adminUsername]);
  if (found.rowCount === 0) {
    await auth.api.signUpEmail({
      body: {
        email: hiddenEmail(config.adminUsername),
        password: config.adminPassword ?? randomBytes(32).toString("hex"),
        name: config.adminUsername,
        username: config.adminUsername,
      },
    });
  } else if (config.adminPassword) {
    // .env is the one place the admin password is set, so a change there wins.
    await setPassword(auth, pool, found.rows[0].id, config.adminPassword);
  }
  await pool.query(`UPDATE "user" SET role = 'admin' WHERE username = $1`, [config.adminUsername]);
}
