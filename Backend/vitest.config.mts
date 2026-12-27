import { defineConfig } from "vitest/config";

// Database tests use their own database and share it, so files run one at a time
export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 60_000,
    globalSetup: "./test/setup.ts",
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL || "postgresql://tickets:tickets@localhost:5432/tickets_test?connection_limit=60" },
  },
});
