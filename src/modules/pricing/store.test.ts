import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withStore } from "@/lib/tenancy";
import { admin, asGuest, asMember, createBusiness, expectDatabaseError } from "@/test/tenancy";
import { priceLists } from "./schema";
import { storeOffersTrade } from "./store";

// app.store_offers_trade answers only yes or no, and only for the current store.

async function storeWithLists(trade: boolean) {
  const business = await createBusiness();
  await admin()
    .insert(priceLists)
    .values([
      { businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true },
      ...(trade
        ? [{ businessId: business.businessId, name: "Reseller", label: "Reseller price" }]
        : []),
    ]);
  return business;
}

describe("storeOffersTrade", () => {
  it("is true only for a store with a list besides Retail", async () => {
    const trade = await storeWithLists(true);
    const retailOnly = await storeWithLists(false);
    expect(await withStore(trade.slug, storeOffersTrade)).toBe(true);
    expect(await withStore(retailOnly.slug, storeOffersTrade)).toBe(false);
  });

  it("says nothing outside a store context", async () => {
    const trade = await storeWithLists(true);
    const asWorkspace = await asMember(trade, ({ tx }) =>
      tx.execute<{ offers: boolean }>(sql`select app.store_offers_trade() as offers`),
    );
    expect(asWorkspace[0]!.offers).toBe(false);
    const guest = await asGuest((tx) =>
      tx.execute<{ offers: boolean }>(sql`select app.store_offers_trade() as offers`),
    );
    expect(guest[0]!.offers).toBe(false);
  });

  it("is closed to the API roles", async () => {
    const [row] = await admin().execute<{ anon: boolean | null }>(
      sql`select case when exists (select 1 from pg_roles where rolname = 'anon')
          then has_function_privilege('anon', 'app.store_offers_trade()', 'execute') end as anon`,
    );
    expect(row!.anon === null || row!.anon === false).toBe(true);
    await expectDatabaseError(
      admin().execute(sql`set local role anon; select app.store_offers_trade()`),
      /permission denied|does not exist/,
    );
  });
});
