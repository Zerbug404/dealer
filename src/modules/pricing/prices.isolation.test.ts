import { randomUUID } from "node:crypto";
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
import { priceLists, prices } from "./schema";

// Cross-business tests for prices (docs/rules/tenancy.md, rule 6).

/** A business with Retail, a Reseller list and one product with one variant. */
async function sellerWithCatalog() {
  const business = await createBusiness();
  const [retail] = await admin()
    .insert(priceLists)
    .values({ businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true })
    .returning();
  const [reseller] = await admin()
    .insert(priceLists)
    .values({ businessId: business.businessId, name: "Reseller", label: "Reseller price" })
    .returning();
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(
    sql`insert into products (id, business_id, name) values (${productId}, ${business.businessId}, 'Lamp')`,
  );
  await admin().execute(
    sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
        values (${variantId}, ${business.businessId}, ${productId}, 'LMP-1', 450000)`,
  );
  return { ...business, retailId: retail!.id, resellerId: reseller!.id, variantId };
}

describe("prices", () => {
  it("owners and staff enter, change and remove prices in their own lists", async () => {
    const a = await sellerWithCatalog();
    const staff = { businessId: a.businessId, userId: await addMember(a.businessId, "staff") };
    for (const member of [a, staff]) {
      const [row] = await asMember(member, ({ tx }) =>
        tx
          .insert(prices)
          .values({
            businessId: a.businessId,
            priceListId: a.resellerId,
            variantId: a.variantId,
            price: 400_000,
          })
          .returning(),
      );
      await asMember(member, ({ tx }) =>
        tx.update(prices).set({ price: 390_000 }).where(eq(prices.id, row!.id)),
      );
      const removed = await asMember(member, ({ tx }) =>
        tx.delete(prices).where(eq(prices.id, row!.id)).returning({ price: prices.price }),
      );
      expect(removed).toEqual([{ price: 390_000 }]);
    }
  });

  it("Retail never has entered prices, and prices are never negative or too large", async () => {
    const a = await sellerWithCatalog();
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(prices).values({
          businessId: a.businessId,
          priceListId: a.retailId,
          variantId: a.variantId,
          price: 1,
        }),
      ),
      /Retail has no entered prices/,
    );
    // Not even the owner connection, which RLS does not restrict.
    await expectDatabaseError(
      admin()
        .insert(prices)
        .values({
          businessId: a.businessId,
          priceListId: a.retailId,
          variantId: a.variantId,
          price: 1,
        }),
      /Retail has no entered prices/,
    );
    for (const price of [-1, 100_000_000_001]) {
      await expectDatabaseError(
        asMember(a, ({ tx }) =>
          tx.insert(prices).values({
            businessId: a.businessId,
            priceListId: a.resellerId,
            variantId: a.variantId,
            price,
          }),
        ),
        /check constraint/,
      );
    }
  });

  it("a member sees and changes only their own business's prices", async () => {
    const a = await sellerWithCatalog();
    const b = await sellerWithCatalog();
    const [theirs] = await admin()
      .insert(prices)
      .values({
        businessId: b.businessId,
        priceListId: b.resellerId,
        variantId: b.variantId,
        price: 300_000,
      })
      .returning();
    expect(await asMember(a, ({ tx }) => tx.select().from(prices))).toEqual([]);
    expect(
      await asMember(a, ({ tx }) =>
        tx.update(prices).set({ price: 1 }).where(eq(prices.id, theirs!.id)).returning(),
      ),
    ).toEqual([]);
    expect(
      await asMember(a, ({ tx }) => tx.delete(prices).where(eq(prices.id, theirs!.id)).returning()),
    ).toEqual([]);
    const [stored] = await admin().select().from(prices).where(eq(prices.id, theirs!.id));
    expect(stored!.price).toBe(300_000);
  });

  it("refuses prices in another business, or with another business's list or variant", async () => {
    const a = await sellerWithCatalog();
    const b = await sellerWithCatalog();
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(prices).values({
          businessId: b.businessId,
          priceListId: b.resellerId,
          variantId: b.variantId,
          price: 1,
        }),
      ),
      /row-level security/,
    );
    // Guessed ids of B's list or variant, inside A's own business.
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(prices).values({
          businessId: a.businessId,
          priceListId: b.resellerId,
          variantId: a.variantId,
          price: 1,
        }),
      ),
      /foreign key/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(prices).values({
          businessId: a.businessId,
          priceListId: a.resellerId,
          variantId: b.variantId,
          price: 1,
        }),
      ),
      /foreign key/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.update(prices).set({ businessId: b.businessId })),
      /permission denied/,
    );
  });

  it("guests and forged business settings see no prices", async () => {
    const a = await sellerWithCatalog();
    await admin().insert(prices).values({
      businessId: a.businessId,
      priceListId: a.resellerId,
      variantId: a.variantId,
      price: 1,
    });
    expect(await asGuest((tx) => tx.select().from(prices))).toEqual([]);
    const forged = await asGuest(async (tx) => {
      await tx.execute(sql`select set_config('app.business_id', ${a.businessId}, true)`);
      return tx.select().from(prices);
    });
    expect(forged).toEqual([]);
  });

  it("deleting a list removes its entered prices", async () => {
    const a = await sellerWithCatalog();
    await admin().insert(prices).values({
      businessId: a.businessId,
      priceListId: a.resellerId,
      variantId: a.variantId,
      price: 1,
    });
    await asMember(a, ({ tx }) => tx.delete(priceLists).where(eq(priceLists.id, a.resellerId)));
    expect(await admin().select().from(prices).where(eq(prices.businessId, a.businessId))).toEqual(
      [],
    );
  });
});
