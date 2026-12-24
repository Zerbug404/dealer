import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Database tests use a local Postgres. Defaults match `pnpm db:test:start`; CI sets its own URLs.
process.env.DATABASE_ADMIN_URL ??= "postgres://postgres@localhost:54329/dealer_test";
process.env.DATABASE_URL ??= "postgres://dealer_app:dealer_app@localhost:54329/dealer_test";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@app": fileURLToPath(new URL("./app", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "app/**/*.test.ts"],
    globalSetup: ["src/test/global-setup.ts"],
  },
});
