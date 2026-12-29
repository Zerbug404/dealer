// Loads the demo stores into a LOCAL or DEVELOPMENT database, or writes them as one SQL file.
//   DATABASE_ADMIN_URL=postgres://... node scripts/demo/load.mjs
//   node scripts/demo/load.mjs --sql demo.sql
// Loading again replaces the prepared stores. People's own copies stay as they are. It
// refuses the live database, like scripts/migrate.mjs: that needs the founder's own yes.
import { writeFileSync } from "node:fs";
import postgres from "postgres";
import { projectOf, supabaseProjects } from "../../src/lib/supabase-projects.mjs";
import { buyerRows, buyers, idFor, storeRows } from "./activity.mjs";
import { stores } from "./stores.mjs";

const quote = (value) => `$demo$${value}$demo$`;

/** Inserts rows with only the columns they name, so every other column keeps its default. */
function insert(table, rows, conflict = "") {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]).join(", ");
  const text = [];
  for (let at = 0; at < rows.length; at += 1000) {
    text.push(
      `insert into public.${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::public.${table}, ${quote(JSON.stringify(rows.slice(at, at + 1000)))}::jsonb) ${conflict}`,
    );
  }
  return text;
}

/** The statements that load everything. Run them in one transaction. */
export function demoStatements(now = Date.now()) {
  const anchor = new Date(now).toISOString();
  const replace = "on conflict (id) do update set ";
  const newer = (row) =>
    replace +
    Object.keys(row)
      .filter((column) => !["id", "slug", "demo", "store_state"].includes(column))
      .map((column) => `${column} = excluded.${column}`)
      .join(", ");
  const people = buyerRows(now);
  const statements = [
    "select set_config('app.demo_copying', 'on', true)",
    ...insert("businesses", people, newer(people[0])),
    `insert into public.demo_templates (business_id, kind, position, industry, summary, anchor) values ('${buyers[0].id}', 'buyer', 0, 'Retail shop', 'The shop you play when you buy as a trade customer.', '${anchor}') on conflict (business_id) do update set anchor = excluded.anchor`,
  ];
  stores.forEach((store, position) => {
    const { businesses, ...tables } = storeRows(store, now);
    const id = idFor(`store:${store.key}`);
    statements.push(
      ...[
        "payments",
        "bill_items",
        "bills",
        "orders",
        "analytics_events",
        "trade_access",
        "products",
        "categories",
        "price_lists",
      ].map((table) => `delete from public.${table} where business_id = '${id}'`),
      ...insert("businesses", businesses, newer(businesses[0])),
      ...Object.entries(tables).flatMap(([table, rows]) => insert(table, rows)),
      `insert into public.demo_templates (business_id, kind, position, industry, summary, anchor) values ('${id}', 'store', ${position + 1}, ${quote(store.industry)}, ${quote(store.summary)}, '${anchor}') on conflict (business_id) do update set position = excluded.position, industry = excluded.industry, summary = excluded.summary, anchor = excluded.anchor`,
    );
  });
  return statements;
}

/** Loads the stores through an owner connection (the `postgres` package). */
export async function loadDemos(sql, now) {
  await sql.begin(async (tx) => {
    for (const statement of demoStatements(now)) await tx.unsafe(statement);
  });
}

async function main() {
  const file = process.argv[2] === "--sql" ? process.argv[3] : null;
  if (file) {
    writeFileSync(file, `begin;\n${demoStatements().join(";\n")};\ncommit;\n`);
    console.log(`Wrote ${file}`);
  } else {
    const url = process.env.DATABASE_ADMIN_URL ?? "";
    const project = projectOf(url);
    if (project !== "local" && project !== supabaseProjects.development) {
      console.error("Refused: DATABASE_ADMIN_URL must be a local or the development database.");
      process.exit(1);
    }
    const sql = postgres(url, { max: 1, onnotice: () => {} });
    try {
      await loadDemos(sql);
      console.log(`Loaded ${stores.length} demo stores.`);
    } finally {
      await sql.end();
    }
  }
}

if (process.argv[1]?.endsWith("demo/load.mjs")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "The demos were not loaded.");
    process.exitCode = 1;
  });
}
