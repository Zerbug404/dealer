import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  addMember,
  admin,
  asGuest,
  asMember,
  createBusiness,
  expectDatabaseError,
} from "@/test/tenancy";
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

  it("an owner creates, edits and deletes their own lists other than Retail", async () => {
    const a = await businessWithRetail();
    const [list] = await asMember(a, ({ tx }) =>
      tx
        .insert(priceLists)
        .values({
          businessId: a.businessId,
          name: "Wholesale",
          label: "Wholesale price",
          percentOffBp: 2_000,
        })
        .returning(),
    );
    expect(list).toMatchObject({ percentOffBp: 2_000, showRetailStrike: false, isRetail: false });
    await asMember(a, ({ tx }) =>
      tx
        .update(priceLists)
        .set({ label: "Trade", showRetailStrike: true })
        .where(eq(priceLists.id, list!.id)),
    );
    const deleted = await asMember(a, ({ tx }) =>
      tx.delete(priceLists).where(eq(priceLists.id, list!.id)).returning({ id: priceLists.id }),
    );
    expect(deleted).toEqual([{ id: list!.id }]);
  });

  it("nobody in the app changes or deletes Retail, or makes a second one", async () => {
    const a = await businessWithRetail();
    const changed = await asMember(a, ({ tx }) =>
      tx
        .update(priceLists)
        .set({ name: "Changed" })
        .where(eq(priceLists.isRetail, true))
        .returning(),
    );
    expect(changed).toEqual([]);
    const deleted = await asMember(a, ({ tx }) =>
      tx.delete(priceLists).where(eq(priceLists.isRetail, true)).returning(),
    );
    expect(deleted).toEqual([]);
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .insert(priceLists)
          .values({ businessId: a.businessId, name: "R2", label: "R2", isRetail: true }),
      ),
      /row-level security/,
    );
    await expectDatabaseError(
      admin()
        .update(priceLists)
        .set({ percentOffBp: 500 })
        .where(eq(priceLists.businessId, a.businessId)),
      /price_lists_retail_has_no_rule/,
    );
  });

  it("staff cannot create, change or delete lists", async () => {
    const a = await businessWithRetail();
    const [list] = await admin()
      .insert(priceLists)
      .values({ businessId: a.businessId, name: "Reseller", label: "Reseller" })
      .returning();
    const staff = { businessId: a.businessId, userId: await addMember(a.businessId, "staff") };
    await expectDatabaseError(
      asMember(staff, ({ tx }) =>
        tx.insert(priceLists).values({ businessId: a.businessId, name: "Dealer", label: "Dealer" }),
      ),
      /row-level security/,
    );
    expect(
      await asMember(staff, ({ tx }) =>
        tx
          .update(priceLists)
          .set({ name: "Changed" })
          .where(eq(priceLists.id, list!.id))
          .returning(),
      ),
    ).toEqual([]);
    expect(
      await asMember(staff, ({ tx }) =>
        tx.delete(priceLists).where(eq(priceLists.id, list!.id)).returning(),
      ),
    ).toEqual([]);
  });

  it("an owner cannot create, change or delete another business's lists", async () => {
    const a = await businessWithRetail();
    const b = await businessWithRetail();
    const [theirs] = await admin()
      .insert(priceLists)
      .values({ businessId: b.businessId, name: "Reseller", label: "Reseller" })
      .returning();
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(priceLists).values({ businessId: b.businessId, name: "Dealer", label: "Dealer" }),
      ),
      /row-level security/,
    );
    expect(
      await asMember(a, ({ tx }) =>
        tx
          .update(priceLists)
          .set({ name: "Mine" })
          .where(eq(priceLists.id, theirs!.id))
          .returning(),
      ),
    ).toEqual([]);
    expect(
      await asMember(a, ({ tx }) =>
        tx.delete(priceLists).where(eq(priceLists.id, theirs!.id)).returning(),
      ),
    ).toEqual([]);
    // The business column itself cannot be changed.
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.update(priceLists).set({ businessId: b.businessId })),
      /permission denied/,
    );
  });

  it("no list is turned into Retail, and a forged business setting creates nothing", async () => {
    const a = await businessWithRetail();
    const [list] = await admin()
      .insert(priceLists)
      .values({ businessId: a.businessId, name: "Reseller", label: "Reseller" })
      .returning();
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.update(priceLists).set({ isRetail: true }).where(eq(priceLists.id, list!.id)),
      ),
      /permission denied/,
    );
    await expectDatabaseError(
      asGuest(async (tx) => {
        await tx.execute(sql`select set_config('app.business_id', ${a.businessId}, true)`);
        await tx
          .insert(priceLists)
          .values({ businessId: a.businessId, name: "Forged", label: "F" });
      }),
      /row-level security/,
    );
  });

  it("refuses percentages outside 0.01 to 99.99 %", async () => {
    const a = await businessWithRetail();
    for (const percentOffBp of [0, 10_000]) {
      await expectDatabaseError(
        asMember(a, ({ tx }) =>
          tx.insert(priceLists).values({
            businessId: a.businessId,
            name: `L${percentOffBp}`,
            label: "L",
            percentOffBp,
          }),
        ),
        /check constraint/,
      );
    }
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
