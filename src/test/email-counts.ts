import postgres from "postgres";
import { afterAll, beforeAll } from "vitest";

/**
 * Makes test files that read or fill the platform's daily email count run one after
 * another: files run at the same time, and that count is one row for every store.
 */
export function shareEmailCounts() {
  let connection: postgres.Sql;
  beforeAll(async () => {
    connection = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
    // Held by this connection until it closes.
    await connection`select pg_advisory_lock(hashtext('test: daily email count'))`;
  }, 60_000);
  afterAll(async () => {
    await connection.end();
  });
}
