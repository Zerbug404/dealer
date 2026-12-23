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
import {
  differences,
  docker,
  psql,
  readContainerManifest,
  requireDocker,
  supabase,
} from "./supabase.mjs";

const name = "dealer-restore-test";

/** Containers and stored data of the throwaway database that are still on this computer. */
function leftovers() {
  const filter = ["--filter", `name=${name}`, "--format", "{{.Names}}"];
  const found = [
    docker(["ps", "--all", ...filter]),
    docker(["volume", "ls", ...filter.slice(0, 2), "--quiet"]),
  ];
  if (found.some((result) => result.status !== 0)) throw new Error("Docker did not answer.");
  return found.flatMap((result) => result.stdout.split(/\s+/).filter(Boolean));
}

/**
 * Supabase's tool opens the throwaway database to the whole local network, with a well-known
 * password. Taking it off every network closes that before any customer data goes in.
 */
function takeOffline(container) {
  const networks = () => {
    const result = docker(["inspect", "--format", "{{json .NetworkSettings.Networks}}", container]);
    if (result.status !== 0) throw new Error("Docker could not describe the throwaway database.");
    return Object.keys(JSON.parse(result.stdout) ?? {});
  };
  for (const network of networks())
    docker(["network", "disconnect", "--force", network, container]);
  if (networks().length > 0) {
    throw new Error(
      "The throwaway database could not be taken off the network. Nothing was restored.",
    );
  }
}

/** Deletes the throwaway database and its data, and checks that they are gone. */
function stop(work) {
  try {
    supabase(["stop", "--no-backup"], { cwd: work, quiet: true });
    if (leftovers().length === 0) return;
  } catch {
    // The message below covers it.
  }
  process.exitCode = 1;
  console.error(
    `The throwaway database may still be on this computer, with customer data. In Docker Desktop, delete every container and volume named "${name}".`,
  );
}

export function restoreTest(folder) {
  requireDocker();
  const read = (file) => readFileSync(join(folder, file), "utf8");
  const expected = JSON.parse(read("manifest.json"));

  // The end-to-end tests' local stack, under another name and on other ports: below 32768,
  // because systems lend higher ports to outgoing connections, which can then block the start.
  const work = mkdtempSync(join(tmpdir(), `${name}-`));
  mkdirSync(join(work, "supabase"));
  const config = readFileSync(join(import.meta.dirname, "../../supabase/config.jsonc"), "utf8")
    .replace('"project_id": "dealer"', `"project_id": "${name}"`)
    .replace(/\b543(2\d)\b/g, "253$1");
  writeFileSync(join(work, "supabase", "config.jsonc"), config);

  try {
    // An interrupted test can leave its database behind.
    if (leftovers().length > 0) supabase(["stop", "--no-backup"], { cwd: work, quiet: true });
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

    takeOffline(database);
    console.log("The throwaway database is off the network. Restoring...");
    const schema = read("schema.sql");
    // Only an administrator can give tables to another role before that role has its access. A project
    // with one owner, like production, restores with the login a hosted project gives you.
    const owners = [...schema.matchAll(/ OWNER TO "?(\w+)"?;$/gm)].map((match) => match[1]);
    // The login stays the same, because what others may do with a new table depends on who
    // creates it.
    if (owners.some((owner) => owner !== "postgres")) {
      console.log("Some tables have other owners: restoring with administrator rights.");
      const raised = psql(database, [], "alter role postgres superuser;", "supabase_admin");
      if (raised.status !== 0) throw new Error("The restore could not get administrator rights.");
    }
    const sql = [
      // Supabase's tool adds this empty schema to local databases only. Hosted projects have
      // none, so it goes before the restore, and the comparison needs no exception for it.
      "drop schema if exists _realtime;",
      read("roles.sql"),
      read("prepare.sql"),
      schema,
      "set session_replication_role = replica;",
      read("data.sql"),
      "reset all;",
      read("extras.sql"),
    ].join("\n");
    const result = psql(database, ["-1"], sql);
    // psql repeats the failing row, which can hold customer details: show only the error itself.
    if (result.status !== 0) {
      throw new Error((result.stderr.match(/ERROR:.*/) ?? ["The restore failed."])[0]);
    }
    return differences(expected, readContainerManifest(database));
  } finally {
    stop(work);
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
    if (process.exitCode) throw new Error("The throwaway database was not deleted.");
    console.log("\nPASSED: every table, access rule and function came back exactly as saved.");
  } catch (error) {
    console.error(`\nFAILED: ${error.message}`);
    process.exit(1);
  }
}
