import { inspect } from "node:util";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { DatabaseError, safeDatabaseError } from "./database-error";
import { NotFoundError, withGuest } from "./tenancy";

const secret = "Nimal-94771234567";
const failure = (fn: Parameters<typeof withGuest>[0]) =>
  withGuest(fn).then(
    () => undefined,
    (error: unknown) => error,
  );

it("keeps the code and constraint of a failed query, and none of its values", async () => {
  // A row that breaks a check, a value that cannot be read, and a missing table.
  const errors = [
    await failure(async ({ tx }) => {
      await tx.execute(sql`create temp table t (name text constraint t_name check (name = ''))`);
      await tx.execute(sql`insert into t values (${secret})`);
    }),
    await failure(({ tx }) => tx.execute(sql`select ${secret}::text::uuid`)),
    await failure(({ tx }) => tx.execute(sql`select ${secret}::text from no_such_table`)),
  ];
  for (const error of errors) {
    expect(error).toBeInstanceOf(DatabaseError);
    expect(inspect(error, { depth: 9, showHidden: true })).not.toContain(secret);
  }
  expect(errors.map((error) => (error as { cause: { code: string } }).cause.code)).toEqual([
    "23514",
    "22P02",
    "42P01",
  ]);
  expect(errors[0]).toMatchObject({ cause: { constraint_name: "t_name" } });
});

it("covers a check that only fails when the transaction ends", async () => {
  const error = await failure(async ({ tx }) => {
    await tx.execute(sql`create temp table d (name text unique deferrable initially deferred)`);
    await tx.execute(sql`insert into d values (${secret}), (${secret})`);
  });
  expect(error).toMatchObject({ name: "DatabaseError", cause: { code: "23505" } });
  expect(inspect(error, { depth: 9, showHidden: true })).not.toContain(secret);
});

it("drops the parameters the driver hangs on a lost connection", () => {
  const lost = Object.assign(new Error("write CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" });
  Object.defineProperty(lost, "parameters", { value: [secret], enumerable: false });
  const error = safeDatabaseError(new DrizzleQueryError("select $1", [secret], lost));
  expect(error).toMatchObject({ cause: { code: "CONNECTION_CLOSED" } });
  expect(inspect(error, { depth: 9, showHidden: true })).not.toContain(secret);
});

it("leaves the app's own errors alone", async () => {
  const own = new NotFoundError();
  expect(await failure(() => Promise.reject(own))).toBe(own);
});
