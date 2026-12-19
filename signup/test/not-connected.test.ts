import { expect, test } from "vitest";
import { notConnectedHost } from "../src/hosts/not-connected.js";

test("before Railway is connected, making a family says what's missing", async () => {
  const host = notConnectedHost();
  await expect(host.create({ slug: "raos", familyName: "Raos", serverSettings: {} }, async () => {}, async () => true)).rejects.toThrow(
    /RAILWAY_TOKEN/,
  );
});
