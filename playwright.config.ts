import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run the real app against the local Supabase stack (`supabase start`).
// See e2e/README.md. They never point at a hosted project.
const port = 3100;

// The dev server would otherwise fall back to .env.local, which may point at a hosted project.
// Refuse to start unless every database and Supabase address is on this computer.
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "DATABASE_URL", "DATABASE_ADMIN_URL"]) {
  const value = process.env[name];
  if (name !== "DATABASE_ADMIN_URL" && !value) {
    throw new Error(`${name} must be set to the local stack. See e2e/README.md.`);
  }
  if (value && !["127.0.0.1", "localhost"].includes(new URL(value).hostname)) {
    throw new Error(`${name} must point at the local stack, not ${new URL(value).hostname}`);
  }
}
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      testIgnore: "backup.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    // Alone and last: a backup needs a database that nothing is changing.
    { name: "backup", testMatch: "backup.spec.ts", dependencies: ["desktop"] },
  ],
  webServer: {
    // CI tests the production build; locally the dev server is quicker to start.
    command: process.env.CI ? `pnpm build && pnpm start -p ${port}` : `pnpm dev -p ${port}`,
    url: baseURL,
    // Never reuse a server already on the port: it may be pointed at a hosted project.
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
