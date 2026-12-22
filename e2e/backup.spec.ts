import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { createUser } from "./support/supabase";

// The real backup and restore scripts (docs/backups.md), on the local stack after the other
// tests have filled it with businesses, orders and bills.
test("a backup restores into a new database with nothing lost or changed", async () => {
  test.setTimeout(8 * 60_000);
  const owner = await createUser("Backup owner");
  const storage = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.E2E_SUPABASE_SECRET_KEY!,
  ).storage;
  const upload = await storage
    .from("logos")
    .upload(`${owner.id}/${owner.id}.png`, Buffer.from("a test logo"), {
      contentType: "image/png",
    });
  expect(upload.error).toBeNull();

  // Hosted projects lack this empty schema, which Supabase's tool adds to local databases.
  const sql = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
  await sql`drop schema if exists _realtime`;
  await sql.end();

  const folder = mkdtempSync(join(tmpdir(), "dealer-backup-"));
  try {
    execFileSync("node", ["scripts/backup/backup.mjs", "local", folder], { stdio: "inherit" });
    expect(readFileSync(join(folder, `files/logos/${owner.id}/${owner.id}.png`), "utf8")).toBe(
      "a test logo",
    );
    const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    expect(manifest.tables["public.orders"].rows).toBeGreaterThan(0);
    expect(manifest.tables["public.bills"].rows).toBeGreaterThan(0);

    const restored = execFileSync("node", ["scripts/backup/restore-test.mjs", folder], {
      encoding: "utf8",
      stdio: ["inherit", "pipe", "inherit"],
    });
    expect(restored).toContain("off the network");
    expect(restored).toContain("PASSED");

    // A backup that lost a row must fail the test, not pass it.
    manifest.tables["public.orders"].rows += 1;
    writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest));
    const damaged = spawnSync("node", ["scripts/backup/restore-test.mjs", folder], {
      encoding: "utf8",
    });
    expect(damaged.status).toBe(1);
    expect(damaged.stderr).toContain("public.orders");

    // The copy holds customer data, so nothing of it may stay behind, also after a failure.
    const name = ["--quiet", "--filter", "name=dealer-restore-test"];
    expect(execFileSync("docker", ["ps", "--all", ...name], { encoding: "utf8" })).toBe("");
    expect(execFileSync("docker", ["volume", "ls", ...name], { encoding: "utf8" })).toBe("");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
