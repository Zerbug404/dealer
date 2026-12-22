// Applies SQL files in db/migrations in name order, once each, inside a transaction.
// Usage: DATABASE_ADMIN_URL=postgres://... node scripts/migrate.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { projectOf, supabaseProjects } from "../src/lib/supabase-projects.mjs";

const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error("Set DATABASE_ADMIN_URL to a database owner connection string.");
  process.exit(1);
}

// Production migrations go through the founder's approval (docs/decisions/0015), never this script.
const project = projectOf(url);
if (project !== "local" && (project === "unknown" || project !== supabaseProjects.development)) {
  console.error(
    `Refused: DATABASE_ADMIN_URL points at ${project === supabaseProjects.production ? "PRODUCTION" : `project ${project}`}.`,
  );
  process.exit(1);
}

const dir = "db/migrations";
const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  // A private schema: not exposed by the Supabase data API, not readable by the app.
  await sql`create schema if not exists migrations`;
  await sql`revoke all on schema migrations from public`;
  await sql`create table if not exists migrations.applied (
    name text primary key,
    applied_at timestamptz not null default now()
  )`;
  const applied = new Set((await sql`select name from migrations.applied`).map((r) => r.name));
  const pending = readdirSync(dir)
    .filter((name) => name.endsWith(".sql") && !applied.has(name))
    .sort();

  for (const name of pending) {
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(join(dir, name), "utf8"));
      await tx`insert into migrations.applied (name) values (${name})`;
    });
    console.log(`Applied ${name}`);
  }
  if (pending.length === 0) console.log("Database is up to date.");
} finally {
  await sql.end();
}
