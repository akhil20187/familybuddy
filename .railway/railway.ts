import { defineRailway, github, postgres, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  // Both parts deploy on their own when main changes on GitHub (each only if its folders changed).
  const repo = github("akhil20187/familybuddy", { branch: "main" });
  const Postgres = postgres("Postgres", { region: "asia-southeast1-eqsg3a" });
  Postgres.deploy = { multiRegionConfig: { "asia-southeast1-eqsg3a": { numReplicas: 1 } } };
  Postgres.networking = { privateNetworkEndpoint: "postgres" };
  const botVolume = volume("bot-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "asia-southeast1-eqsg3a", sizeMB: 5000 });
  const postgresVolume = volume("postgres-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "asia-southeast1-eqsg3a", sizeMB: 5000 });
  // The family app server (website + API). Built from the repo root because it also builds app/.
  // Only rebuilt when something under server/ or app/ changes.
  const server = service("server", {
    source: repo,
    build: {
      buildEnvironment: "V3",
      builder: "DOCKERFILE",
      dockerfilePath: "server/Dockerfile",
      watchPatterns: ["/server/**", "/app/**"],
    },
    deploy: {
      healthcheckPath: "/", // Railway switches to a new version only once this page answers
      healthcheckTimeout: 120,
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 5,
    },
    replicas: { "asia-southeast1-eqsg3a": 1 },
  });
  // Buddy (the bot). Only rebuilt when something under bot/ changes.
  // Its health check is asked on PORT, which is set to 8787 (the port Buddy listens on).
  const bot = service("bot", {
    source: repo,
    build: {
      buildEnvironment: "V3",
      builder: "DOCKERFILE",
      dockerfilePath: "bot/Dockerfile",
      watchPatterns: ["/bot/**"],
    },
    deploy: {
      healthcheckPath: "/health",
      healthcheckTimeout: 120,
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 5,
    },
    replicas: { "asia-southeast1-eqsg3a": 1 },
    volumeMounts: { "/data": botVolume },
  });

  return project("familybuddy", {
    variables: { managed: false },
    resources: [server, bot, Postgres, botVolume, postgresVolume],
  });
});
