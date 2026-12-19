// Used until RAILWAY_TOKEN is set: the sign-up page works and collects sign-ups,
// but approving a family says plainly what's missing instead of crashing.
import type { Host } from "./types.js";

const MISSING = "Railway isn't connected yet. Set RAILWAY_TOKEN, RAILWAY_WORKSPACE_ID and RAILWAY_TEMPLATE_CODE, then try again.";

export function notConnectedHost(): Host {
  return {
    name: "Railway (not connected yet)",
    async create() {
      throw new Error(MISSING);
    },
    async changeServerSetting() {
      throw new Error(MISSING);
    },
    async remove() {
      throw new Error(MISSING);
    },
  };
}
