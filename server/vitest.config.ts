import { defineConfig } from "vitest/config";

// All checks share one test database, so the files run one after another.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 20000, hookTimeout: 20000 } });
