// Proves that a backup restores: node scripts/backup/restore-test.mjs [folder]
// Restores into a new, throwaway database on this computer, compares every table with the
// backup, then deletes the throwaway database. It never connects to a hosted project.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { differences, docker, readManifest, requireDocker, supabase } from "./supabase.mjs";

const name = "dealer-restore-test";

export function restoreTest(folder) {
  requireDocker();
  const read = (file) => readFileSync(join(folder, file), "utf8");
  const expected = JSON.parse(read("manifest.json"));

  // The end-to-end tests' local stack, under another name and on other ports.
  const work = mkdtempSync(join(tmpdir(), `${name}-`));
  mkdirSync(join(work, "supabase"));
  const config = readFileSync(join(import.meta.dirname, "../../supabase/config.jsonc"), "utf8")
    .replace('"project_id": "dealer"', `"project_id": "${name}"`)
    .replace(/\b543(2\d)\b/g, "553$1");
  writeFileSync(join(work, "supabase", "config.jsonc"), config);

  try {
    console.log("Starting a throwaway database (the first time downloads about 2 GB)...");
    supabase(["start"], { cwd: work });
    const containers = docker([
      "ps",
      "--filter",
      `name=${name}`,
      "--format",
      "{{.Names}}",
    ]).stdout.split(/\s+/);
    const database = containers.find((container) => /(^|_)db_/.test(container));
    if (!database) throw new Error("The throwaway database did not start.");

    console.log("Restoring...");
    const sql = [
      read("roles.sql"),
      read("prepare.sql"),
      read("schema.sql"),
      "set session_replication_role = replica;",
      read("data.sql"),
      "reset all;",
      read("extras.sql"),
    ].join("\n");
    const result = docker(
      [
        "exec",
        "-i",
        database,
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-X",
        "-q",
        "-1",
        "-v",
        "ON_ERROR_STOP=1",
        "-f",
        "-",
      ],
      { input: sql },
    );
    // psql repeats the failing row, which can hold customer details: show only the error itself.
    if (result.status !== 0) {
      throw new Error((result.stderr.match(/ERROR:.*/) ?? ["The restore failed."])[0]);
    }
    return differences(expected, readManifest([], work));
  } finally {
    try {
      supabase(["stop", "--no-backup"], { cwd: work, quiet: true });
    } catch {
      console.error(
        `The throwaway database "${name}" may still be running. Remove it in Docker Desktop.`,
      );
    }
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === import.meta.filename) {
  const root = join(homedir(), "dealer-backups");
  try {
    const latest = () =>
      readdirSync(root)
        .filter((name) => existsSync(join(root, name, "manifest.json")))
        .sort((a, b) => a.slice(20).localeCompare(b.slice(20)))
        .at(-1);
    const folder = process.argv[2] ?? (existsSync(root) && latest() && join(root, latest()));
    if (!folder) throw new Error("There is no finished backup yet. Run backup.mjs first.");
    console.log(`Testing ${folder}`);
    const found = restoreTest(folder);
    if (found.length > 0) throw new Error(`The restored copy is different:\n${found.join("\n")}`);
    console.log("\nPASSED: every table, access rule and function came back exactly as saved.");
  } catch (error) {
    console.error(`\nFAILED: ${error.message}`);
    process.exit(1);
  }
}
