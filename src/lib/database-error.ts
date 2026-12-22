import { DrizzleQueryError } from "drizzle-orm/errors";
import postgres from "postgres";

// A failed query's error carries what was being saved: Drizzle puts every parameter in
// its message, and Postgres can put a whole row in `detail`. That would write buyers'
// names, phone numbers and order links to the server's logs, so src/lib/tenancy.ts
// passes every error through here first (docs/rules/money.md, personal data).

/** A query that failed. `cause` has Postgres's code, constraint and message, no values. */
export class DatabaseError extends Error {
  constructor(cause: unknown) {
    super("A database query failed", { cause });
    this.name = "DatabaseError";
  }
}

function withoutValues(error: unknown): unknown {
  if (!(error instanceof postgres.PostgresError)) {
    // A lost connection, for example: the driver hangs the parameters on these too.
    const { message, code } = (error ?? {}) as { message?: string; code?: string };
    return Object.assign(new Error(message ?? "unknown"), { code });
  }
  // Codes 22xxx quote the bad value ("invalid input syntax for type uuid: ..."), except
  // 22023, which our own functions raise with fixed text.
  const quotesValue = error.code.startsWith("22") && error.code !== "22023";
  const safe = new Error(quotesValue ? "invalid value" : error.message);
  safe.name = "PostgresError";
  return Object.assign(safe, {
    code: error.code,
    constraint_name: error.constraint_name,
    table_name: error.table_name,
  });
}

/** The same error when it is not from the database; otherwise one that is safe to log. */
export function safeDatabaseError(error: unknown): unknown {
  if (error instanceof DrizzleQueryError) return new DatabaseError(withoutValues(error.cause));
  if (error instanceof postgres.PostgresError) return new DatabaseError(withoutValues(error));
  return error;
}
