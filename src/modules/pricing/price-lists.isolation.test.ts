import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, asGuest, asMember, createBusiness, expectDatabaseError } from "@/test/tenancy";
import { priceLists } from "./schema";

// Cross-business tests for price_lists (docs/rules/tenancy.md, rule 6).

async function businessWithRetail() {
  const business = await createBusiness();
  await admin().insert(priceLists).values({
    businessId: business.businessId,
    name: "Retail",
    label: "Retail",
    isRetail: true,
  });
  return business;
}

describe("price_lists", () => {
  it("a member sees only their own business's lists", async () => {
    const a = await businessWithRetail();
    const b = await businessWithRetail();
    const visible = await asMember(a, ({ tx }) =>
      tx.select({ businessId: priceLists.businessId }).from(priceLists),
    );
    expect(visible).toEqual([{ businessId: a.businessId }]);
    const other = await asMember(a, ({ tx }) =>
      tx.select().from(priceLists).where(eq(priceLists.businessId, b.businessId)),
    );
    expect(other).toEqual([]);
  });

  it("the app cannot create, rename or delete lists, in any business", async () => {
    const a = await businessWithRetail();
    const b = await createBusiness();
    for (const businessId of [a.businessId, b.businessId]) {
      await expectDatabaseError(
        asMember(a, ({ tx }) =>
          tx.insert(priceLists).values({ businessId, name: "Dealer", label: "Dealer" }),
        ),
        /permission denied/,
      );
    }
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.update(priceLists).set({ name: "Changed" })),
      /permission denied/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.delete(priceLists)),
      /permission denied/,
    );
  });

  it("a business has only one Retail list", async () => {
    const a = await businessWithRetail();
    await expectDatabaseError(
      admin().insert(priceLists).values({
        businessId: a.businessId,
        name: "Retail 2",
        label: "Retail",
        isRetail: true,
      }),
      /duplicate key/,
    );
  });

  it("without a business set, the app sees no lists", async () => {
    await businessWithRetail();
    const rows = await asGuest((tx) => tx.select().from(priceLists));
    expect(rows).toEqual([]);
  });

  it("a forged business setting without membership shows no lists", async () => {
    const a = await businessWithRetail();
    const rows = await asGuest(async (tx) => {
      await tx.execute(sql`select set_config('app.business_id', ${a.businessId}, true)`);
      return tx.select().from(priceLists);
    });
    expect(rows).toEqual([]);
  });
});
