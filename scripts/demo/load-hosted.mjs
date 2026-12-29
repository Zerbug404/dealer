// Loads the demo stores into a hosted project, from the founder's own computer:
//   node scripts/demo/load-hosted.mjs development
//   node scripts/demo/load-hosted.mjs production
// It uses the Supabase sign-in of the backup scripts, so it needs no password (docs/demo.md).
// It asks before it writes, and writes only the prepared stores. Safe to run again.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { supabaseProjects } from "../../src/lib/supabase-projects.mjs";
import { supabase } from "../backup/supabase.mjs";
import { demoStatements } from "./load.mjs";
import { stores } from "./stores.mjs";

/**
 * The statements in parts small enough to send. Supabase's tool takes one statement at a time,
 * so each part is one block, and goes in whole or not at all. A store can be opened
 * only from its last statement on, so a first load that stops halfway shows nobody half a store.
 */
export function demoParts(statements = demoStatements(), limit = 700_000) {
  const rest = statements.slice(1);
  const parts = [];
  let size = Infinity;
  for (const statement of rest) {
    const bytes = Buffer.byteLength(statement);
    // An order and its lines are checked together, so they go in one part.
    const orders = statement.startsWith("insert into public.orders ");
    const lines = statement.startsWith("insert into public.order_items ");
    if (orders || (size + bytes > limit && !lines)) {
      parts.push(["perform set_config('app.demo_copying', 'on', true)"]);
      size = 0;
    }
    parts.at(-1).push(statement);
    size += bytes;
  }
  return parts.map((part) => `do $part$ begin\n${part.join(";\n")};\nend $part$;\n`);
}

/** What is there: the prepared stores, and how much belongs to everyone else. */
export const countSql = `select
  (select count(*) from migrations.applied where name like '0034%')::int as ready,
  (select count(*) from public.demo_templates where kind = 'store')::int as stores,
  (select count(*) from public.orders o join public.demo_templates t on t.business_id = o.business_id)::int as demo_orders,
  (select count(*) from public.businesses where demo is null)::int as real_businesses,
  (select count(*) from public.products p join public.businesses b on b.id = p.business_id where b.demo is null)::int as real_products,
  (select count(*) from public.orders o join public.businesses b on b.id = o.business_id where b.demo is null)::int as real_orders`;

async function main() {
  const name = process.argv[2] ?? "";
  const id = Object.hasOwn(supabaseProjects, name) ? supabaseProjects[name] : undefined;
  if (!id) throw new Error("Say which project: development or production.");
  const cwd = mkdtempSync(join(tmpdir(), "dealer-demos-"));
  const run = (sql, flags) => {
    writeFileSync(join(cwd, "part.sql"), sql);
    return supabase(["db", "query", `--remote=${id}`, ...flags, "--file", "part.sql"], {
      cwd,
      quiet: true,
    });
  };
  const count = () => JSON.parse(run(countSql, ["--read-only", "--output-format", "json"]))[0];
  try {
    console.log(`Looking at dealer-${name} (${id})...`);
    const before = count();
    if (before.ready !== 1) throw new Error("Migration 0034 is not on this database yet.");
    const input = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await input.question(
      `This writes ${stores.length} made-up demo stores to dealer-${name}. No real business is changed.\nType ${name} to go on: `,
    );
    input.close();
    if (answer.trim() !== name) throw new Error("Stopped. Nothing was written.");
    const parts = demoParts();
    for (const [index, part] of parts.entries()) {
      console.log(`Loading part ${index + 1} of ${parts.length}...`);
      run(part, ["--yes"]);
    }
    const after = count();
    const same = ["real_businesses", "real_products", "real_orders"].every(
      (key) => before[key] === after[key],
    );
    if (after.stores !== stores.length) throw new Error("Not every demo store is there.");
    console.log(`\nALL DONE. ${after.stores} demo stores with ${after.demo_orders} orders.`);
    console.log(
      same
        ? "The real businesses, products and orders are the same in number as before."
        : "The number of real businesses, products or orders changed meanwhile. Someone may have used DEALER; tell Claude.",
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv[1] === import.meta.filename) {
  main().catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : "The demos were not loaded."}`);
    process.exitCode = 1;
  });
}
