// Backs up a hosted Supabase project to this computer: node scripts/backup/backup.mjs production
// Read-only for the project. The files hold customer details: they go to a private folder
// in your home folder, never into this repository. See docs/backups.md.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isProjectId, supabaseProjects } from "../../src/lib/supabase-projects.mjs";
import { differences, readManifest, requireDocker, supabase } from "./supabase.mjs";

// A new Supabase project gives its public API roles access to every new table and function.
// The dump does not take that back, so a restore runs this first.
const prepare = ["tables", "functions", "sequences"]
  .map(
    (kind) =>
      `alter default privileges for role postgres in schema public revoke all on ${kind} from anon, authenticated, service_role;\n`,
  )
  .join("");

// Some triggers run even while a restore has triggers off (0025, so nobody can switch the
// access log off that way). Loading a backup would make them log every admin a second time,
// so they pause while the data goes in. In data.sql itself, so no restore can forget it.
const alwaysTriggers = `select format('%I.%I', n.nspname, c.relname) as owner, t.tgname as name
  from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and t.tgenabled = 'A' and not t.tgisinternal`;
const eachTrigger = (command) => `do $$ declare item record; begin
  for item in select * from pg_temp.paused_triggers loop
    execute format('alter table %s ${command} trigger %I', item.owner, item.name);
  end loop;
end $$;\n`;
export const beforeData = `create temporary table paused_triggers as ${alwaysTriggers};
${eachTrigger("disable")}`;
export const afterData = `${eachTrigger("enable always")}drop table pg_temp.paused_triggers;\n`;

/** `target` is [] for the local stack (tests) or a --remote flag with a project id. */
export function backup(target, folder, cwd = folder) {
  requireDocker();
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const at = (name) => (cwd === folder ? name : join(folder, name));

  console.log("Reading the row counts...");
  const before = readManifest(target, cwd);
  console.log("Saving the structure and data...");
  supabase(["db", "dump", ...target, "--role-only", "--file", at("roles.sql")], { cwd });
  supabase(["db", "dump", ...target, "--file", at("schema.sql")], { cwd });
  // Two tables of a Supabase feature we don't use, which its own guide leaves out: a restore
  // is not allowed to write to them.
  const skip = ["--exclude", "storage.buckets_vectors", "--exclude", "storage.vector_indexes"];
  supabase(
    ["db", "dump", ...target, "--data-only", "--use-copy", ...skip, "--file", at("data.sql")],
    { cwd },
  );
  const data = readFileSync(join(folder, "data.sql"), "utf8");
  writeFileSync(join(folder, "data.sql"), `${beforeData}${data}\n${afterData}`);
  writeFileSync(join(folder, "prepare.sql"), prepare);
  writeFileSync(join(folder, "extras.sql"), before.extras.map((line) => `${line};\n`).join(""));

  console.log(`Saving ${before.files.length} uploaded files...`);
  mkdirSync(join(folder, "files"));
  for (const bucket of new Set(before.files.map((file) => file.path.split("/")[0]))) {
    supabase(
      ["storage", "cp", "--recursive", `ss:///${bucket}`, at("files"), ...target, "--experimental"],
      { cwd },
    );
  }
  for (const file of before.files) {
    if (statSync(join(folder, "files", file.path)).size !== file.bytes) {
      throw new Error("An uploaded file was not saved in full. Run the backup again.");
    }
  }

  const changed = differences(before, readManifest(target, cwd));
  if (changed.length > 0) {
    throw new Error(`The database changed during the backup. Run it again.\n${changed.join("\n")}`);
  }
  writeFileSync(join(folder, "manifest.json"), JSON.stringify(before, null, 2));
  return before;
}

if (process.argv[1] === import.meta.filename) {
  const wanted = process.argv[2] ?? "";
  // "local" is the end-to-end tests' own stack (e2e/backup.spec.ts).
  const local = wanted === "local";
  const id = supabaseProjects[wanted] ?? wanted;
  if (!local && !isProjectId(id)) {
    console.error("Say which project: node scripts/backup/backup.mjs production");
    process.exit(1);
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const folder = process.argv[3] ?? join(homedir(), "dealer-backups", `${id}-${stamp}`);
  try {
    const manifest = local ? backup([], folder, process.cwd()) : backup([`--remote=${id}`], folder);
    const rows = Object.values(manifest.tables).reduce((sum, table) => sum + table.rows, 0);
    const size = Math.round(readFileSync(join(folder, "data.sql")).length / 1024);
    console.log(
      `\nBackup saved: ${Object.keys(manifest.tables).length} tables, ${rows} rows, ${manifest.files.length} files (${size} KB of data).`,
    );
    console.log(
      `Folder: ${folder}\nNext, prove that it restores:\n  node scripts/backup/restore-test.mjs`,
    );
  } catch (error) {
    // Half a backup is customer data that nobody can use. A folder you named is left alone.
    if (!process.argv[3]) rmSync(folder, { recursive: true, force: true });
    console.error(`\nNo usable backup was made. ${error.message}`);
    process.exit(1);
  }
}
