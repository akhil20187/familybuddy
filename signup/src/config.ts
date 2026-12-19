// Settings, read once from the environment (or .env when running on a laptop).

export type Config = {
  databaseUrl: string;
  /** This sign-up's own address, like https://fambuddy.app */
  publicUrl: string;
  port: number;
  /** The password for the operator page (/admin), where families are approved. */
  operatorPassword: string;
  /** Where to tell us about a new sign-up. Optional. */
  operatorEmail: string | undefined;
  resendApiKey: string | undefined;
  mailFrom: string;
  railway: { token: string; workspaceId: string; templateCode: string; imageTag?: string; projectPrefix?: string } | undefined;
  /** Give each family name.<familyDomain>. Optional: without it they get a *.up.railway.app address. */
  familyDomain: string | undefined;
  vercel: { token: string; teamId: string | undefined } | undefined;
};

function need(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is missing. See .env.example.`);
  return value;
}

const optional = (env: NodeJS.ProcessEnv, key: string) => env[key]?.trim() || undefined;

export function readConfig(env = process.env): Config {
  const port = Number(env.PORT ?? 3100);
  const operatorPassword = need(env, "OPERATOR_PASSWORD");
  if (operatorPassword.length < 12) throw new Error("OPERATOR_PASSWORD needs at least 12 characters.");
  const token = optional(env, "RAILWAY_TOKEN");
  const vercelToken = optional(env, "VERCEL_TOKEN");
  const familyDomain = optional(env, "FAMILY_DOMAIN");
  if (familyDomain && !vercelToken) throw new Error("FAMILY_DOMAIN needs VERCEL_TOKEN too, to add each family's address.");
  return {
    databaseUrl: need(env, "DATABASE_URL"),
    publicUrl: (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, ""),
    port,
    operatorPassword,
    operatorEmail: optional(env, "OPERATOR_EMAIL"),
    resendApiKey: optional(env, "RESEND_API_KEY"),
    mailFrom: optional(env, "MAIL_FROM") ?? "Family Buddy <hello@fambuddy.app>",
    railway: token
      ? {
          token,
          workspaceId: need(env, "RAILWAY_WORKSPACE_ID"),
          templateCode: need(env, "RAILWAY_TEMPLATE_CODE"),
          imageTag: optional(env, "FAMILY_IMAGE_TAG"),
          projectPrefix: optional(env, "FAMILY_PROJECT_PREFIX"),
        }
      : undefined,
    familyDomain,
    vercel: vercelToken ? { token: vercelToken, teamId: optional(env, "VERCEL_TEAM_ID") } : undefined,
  };
}
