import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { businesses } from "@/modules/accounts/schema";
import { order } from "@/test/orders";
import {
  addMember,
  admin,
  asGuest,
  asMember,
  createBusiness,
  expectDatabaseError,
} from "@/test/tenancy";
import { appDatabase } from "./db";
import { NotFoundError } from "./tenancy";

// Suspending a business closes its workspace in the database itself
// (docs/specs/M6-launch.md, ticket 1; db/migrations/0020_suspension.sql).

type Business = Awaited<ReturnType<typeof createBusiness>>;

const setStatus = (business: Business, status: "active" | "suspended") =>
  admin().update(businesses).set({ status }).where(eq(businesses.id, business.businessId));

/** Runs as the app role with the settings `withBusiness` makes, but without its own check. */
function withSettings<T>(
  business: Business,
  userId: string,
  fn: (
    tx: Parameters<Parameters<ReturnType<typeof appDatabase>["transaction"]>[0]>[0],
  ) => Promise<T>,
) {
  return appDatabase().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.business_id', ${business.businessId}, true), set_config('app.user_id', ${userId}, true)`,
    );
    return fn(tx);
  });
}

describe("a suspended business", () => {
  let suspended: Business;
  let other: Business;
  let placed: { id: string; token: string };

  beforeEach(async () => {
    suspended = await createBusiness({ name: "Suspended" });
    other = await createBusiness({ name: "Other" });
    for (const business of [suspended, other]) {
      await admin().execute(
        sql`insert into categories (business_id, name, slug) values (${business.businessId}, 'Lamps', 'lamps')`,
      );
    }
    placed = await order(suspended);
    await asMember(suspended, ({ tx }) =>
      tx.execute(sql`select * from app.issue_bill(${placed.id})`),
    );
    await setStatus(suspended, "suspended");
  });

  it("is refused by withBusiness for its owner and its staff", async () => {
    const staff = await addMember(suspended.businessId, "staff");
    for (const userId of [suspended.userId, staff]) {
      await expect(asMember({ ...suspended, userId }, async () => "ran")).rejects.toBeInstanceOf(
        NotFoundError,
      );
    }
  });

  it("shows and changes no rows, even without the check in withBusiness", async () => {
    // Every table with a business_id, so new tables are covered without editing this test.
    const tables = await admin().execute<{ name: string }>(sql`
      select c.relname as name from pg_class c join pg_attribute a on a.attrelid = c.oid
      where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
        and a.attname = 'business_id' and has_any_column_privilege('dealer_app', c.oid, 'select')`);
    const names = tables.map((table) => table.name);
    expect(names).toEqual(expect.arrayContaining(["orders", "order_items", "bills", "products"]));
    await withSettings(suspended, suspended.userId, async (tx) => {
      for (const table of ["businesses", ...names]) {
        const rows = await tx.execute(sql`select 1 from ${sql.identifier(table)}`);
        expect([table, rows.length]).toEqual([table, 0]);
      }
      const updated = await tx.execute(sql`update categories set name = 'Taken' returning id`);
      expect([...updated]).toEqual([]);
      const deleted = await tx.execute(sql`delete from categories returning id`);
      expect([...deleted]).toEqual([]);
    });
    await expectDatabaseError(
      withSettings(suspended, suspended.userId, (tx) =>
        tx.execute(
          sql`insert into categories (business_id, name, slug) values (${suspended.businessId}, 'New', 'new')`,
        ),
      ),
      /row-level security/,
    );
    const rows = await admin().execute<{ name: string }>(
      sql`select name from categories where business_id = ${suspended.businessId}`,
    );
    expect(rows.map((row) => row.name)).toEqual(["Lamps"]);
  });

  it("closes the functions that read for the current business", async () => {
    await withSettings(suspended, suspended.userId, async (tx) => {
      expect([...(await tx.execute(sql`select 1 from app.business_members()`))]).toEqual([]);
      expect([...(await tx.execute(sql`select 1 from app.trade_buyers()`))]).toEqual([]);
      const [owner] = await tx.execute<{ is: boolean }>(sql`select app.is_current_owner() as is`);
      expect(owner?.is).toBe(false);
    });
    const unbilled = await order(suspended);
    await expect(
      withSettings(suspended, suspended.userId, (tx) =>
        tx.execute(sql`select * from app.issue_bill(${unbilled.id})`),
      ),
    ).rejects.toThrow();
    const bills = await admin().execute(sql`select 1 from bills where order_id = ${unbilled.id}`);
    expect(bills).toHaveLength(0);
  });

  it("keeps the buyer's order and bill links open", async () => {
    const [orderRows, billRows] = await asGuest(async (tx) => [
      [...(await tx.execute(sql`select 1 from app.order_by_token(${placed.token})`))],
      [...(await tx.execute(sql`select 1 from app.bill_by_token(${placed.token})`))],
    ]);
    expect(orderRows).toHaveLength(1);
    expect(billRows).toHaveLength(1);
  });

  it("does not affect other businesses, and comes back whole when restored", async () => {
    const names = (business: Business) =>
      asMember(business, async ({ tx }) =>
        [...(await tx.execute<{ name: string }>(sql`select name from categories`))].map(
          (row) => row.name,
        ),
      );
    expect(await names(other)).toEqual(["Lamps"]);
    await setStatus(suspended, "active");
    expect(await names(suspended)).toEqual(["Lamps"]);
  });

  it("still gives a guest no business", async () => {
    const rows = await asGuest((tx) =>
      tx.execute<{ id: string | null }>(sql`select app.current_business_id() as id`),
    );
    expect(rows[0]?.id).toBeNull();
  });
});
