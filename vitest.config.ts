import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    env: { TZ: process.env["TZ"] ?? "America/Bogota" },
    // The Windows runner of GitHub is slow with the tests that write to disk.
    testTimeout: process.platform === "win32" ? 20_000 : 5_000,
  },
});
