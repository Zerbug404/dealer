import postgres from "postgres";
import { loadDemos } from "../../scripts/demo/load.mjs";

// The demo businesses in browser tests (decision 0045). Uses DATABASE_ADMIN_URL, which
// playwright.config.ts limits to this computer.

async function asOwner<T>(work: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("DATABASE_ADMIN_URL must be set to use the demos.");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await work(sql);
  } finally {
    await sql.end();
  }
}

/** Loads the prepared demos once, also when several workers ask at the same time. */
export const loadDemoStores = () =>
  asOwner(async (sql) => {
    await sql`select pg_advisory_lock(45)`;
    const [found] = await sql`select 1 from demo_templates limit 1`;
    if (!found) await loadDemos(sql, Date.now());
  });

/** Lets the person's Google email use the demos for a week. */
export const giveDemoAccess = (user: { id: string; email: string }) =>
  asOwner(
    (sql) => sql`insert into demo_access (email, invited_by, expires_at)
      values (${user.email.toLowerCase()}, ${user.id}, now() + interval '7 days')`,
  );

/** The address of the person's own copy of a demo, once they opened it. */
export const demoCopy = (userId: string, name: string) =>
  asOwner(async (sql) => {
    const [row] = await sql<{ slug: string }[]>`
      select c.slug from businesses c join businesses m on m.id = c.demo_of
      where c.demo_owner = ${userId} and m.name = ${name}`;
    return row!.slug;
  });
