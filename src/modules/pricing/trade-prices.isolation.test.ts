import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { takePercentOff } from "@/lib/money";
import { withBusiness, withStore, withUser } from "@/lib/tenancy";
import { addMember, admin, asGuest, createBusiness } from "@/test/tenancy";
import { priceLists } from "./schema";
import { storePrices, tradeCatalogPage, type TradeCatalogFilter } from "./trade-prices";

// Trade prices reach only a member of an approved buyer business, for one list of one
// store (docs/rules/tenancy.md, rules 6 and 7; migration 0016).

type Product = { productId: string; variants: string[] };

async function product(
  businessId: string,
  name: string,
  retailPrices: number[],
  extra: { status?: string; featured?: boolean; brand?: string; stock?: number | null } = {},
): Promise<Product> {
  const productId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name, status, featured, brand)
    values (${productId}, ${businessId}, ${name}, ${extra.status ?? "active"},
      ${extra.featured ?? false}, ${extra.brand ?? ""})`);
  const variants: string[] = [];
  for (const [index, retail] of retailPrices.entries()) {
    const id = randomUUID();
    await admin().execute(sql`insert into product_variants
      (id, business_id, product_id, sku, retail_price, stock_qty)
      values (${id}, ${businessId}, ${productId}, ${`${name}-${index}-${id.slice(0, 6)}`},
        ${retail}, ${extra.stock ?? null})`);
    variants.push(id);
  }
  return { productId, variants };
}

/** A store with Retail, Reseller (entered prices) and Wholesale (20 % off). */
async function store() {
  const seller = await createBusiness({ name: "Seller" });
  const lists = await admin()
    .insert(priceLists)
    .values([
      { businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true },
      {
        businessId: seller.businessId,
        name: "Reseller",
        label: "Reseller price",
        showRetailStrike: true,
      },
      {
        businessId: seller.businessId,
        name: "Wholesale",
        label: "Wholesale price",
        percentOffBp: 2000,
      },
    ])
    .returning();
  return {
    ...seller,
    retailId: lists[0]!.id,
    resellerId: lists[1]!.id,
    wholesaleId: lists[2]!.id,
  };
}

type Store = Awaited<ReturnType<typeof store>>;

/** A buyer business with an approved (or other) record at the store. */
async function buyer(at: Store, listId: string | null, status = "approved") {
  const business = await createBusiness({ name: "Buyer" });
  await admin().execute(sql`insert into trade_access
      (business_id, buyer_business_id, status, price_list_id, decided_at)
    values (${at.businessId}, ${business.businessId}, ${status}, ${listId},
      ${status === "requested" ? null : sql`now()`})`);
  return business;
}

async function enter(at: Store, listId: string, variantId: string, price: number) {
  await admin().execute(sql`insert into prices (business_id, price_list_id, variant_id, price)
    values (${at.businessId}, ${listId}, ${variantId}, ${price})`);
}

const allProducts: TradeCatalogFilter = {
  search: "",
  categorySlug: null,
  brand: null,
  minPrice: null,
  maxPrice: null,
  inStock: false,
  featuredOnly: false,
  sort: "newest",
  limit: 24,
  offset: 0,
};

describe("storePrices", () => {
  it("gives an approved buyer their list's prices: entered wins, else Retail", async () => {
    const s = await store();
    const lamp = await product(s.businessId, "Lamp", [450_000, 500_000]);
    await enter(s, s.resellerId, lamp.variants[0]!, 400_000);
    const b = await buyer(s, s.resellerId);
    const prices = await storePrices(b.userId, s.slug, b.businessId, lamp.variants);
    expect(prices?.get(lamp.variants[0]!)).toMatchObject({
      price: 400_000,
      retailPrice: 450_000,
      source: "entered",
      label: "Reseller price",
      strikeRetail: true,
    });
    // A list of entered prices without a percentage leaves the rest at Retail.
    expect(prices?.get(lamp.variants[1]!)).toMatchObject({ price: 500_000, source: "retail" });
  });

  it("applies the percentage off Retail, rounded half up like takePercentOff", async () => {
    const s = await store();
    const odd = await product(s.businessId, "Odd", [12_345, 1, 99_999_999, 0]);
    const b = await buyer(s, s.wholesaleId);
    const prices = await storePrices(b.userId, s.slug, b.businessId, odd.variants);
    for (const [index, retail] of [12_345, 1, 99_999_999, 0].entries()) {
      expect(prices?.get(odd.variants[index]!)?.price).toBe(takePercentOff(retail, 2000));
    }
    // The SQL used for filters and sort rounds the same way.
    const page = await tradeCatalogPage(b.userId, s.slug, b.businessId, allProducts);
    expect(page.rows[0]).toMatchObject({
      lowPrice: 0,
      highPrice: takePercentOff(99_999_999, 2000),
    });
  });

  it("gives nothing to everyone else", async () => {
    const s = await store();
    const lamp = await product(s.businessId, "Lamp", [450_000]);
    await enter(s, s.resellerId, lamp.variants[0]!, 400_000);
    const approved = await buyer(s, s.resellerId);
    const ask = (userId: string, buyerId: string, slug = s.slug) =>
      storePrices(userId, slug, buyerId, lamp.variants);

    // A member of a requested, declined or revoked buyer.
    for (const status of ["requested", "declined", "revoked"]) {
      const b = await buyer(s, null, status);
      expect(await ask(b.userId, b.businessId)).toBeNull();
    }
    // Someone using the approved buyer's id without being its member.
    const stranger = await createBusiness({ name: "Stranger" });
    expect(await ask(stranger.userId, approved.businessId)).toBeNull();
    // Staff of the approved buyer may see them; the seller's own people may not.
    const staff = await addMember(approved.businessId, "staff");
    expect(await ask(staff, approved.businessId)).not.toBeNull();
    expect(await ask(s.userId, s.businessId)).toBeNull();
    // Approved at another store.
    const other = await store();
    expect(await ask(approved.userId, approved.businessId, other.slug)).toBeNull();
    // A suspended buyer business.
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${approved.businessId}`,
    );
    expect(await ask(approved.userId, approved.businessId)).toBeNull();
  });

  it("leaves out inactive products and other stores' variants", async () => {
    const s = await store();
    const other = await store();
    const live = await product(s.businessId, "Live", [1_000]);
    const draft = await product(s.businessId, "Draft", [1_000], { status: "hidden" });
    const elsewhere = await product(other.businessId, "Elsewhere", [1_000]);
    const b = await buyer(s, s.wholesaleId);
    const prices = await storePrices(b.userId, s.slug, b.businessId, [
      ...live.variants,
      ...draft.variants,
      ...elsewhere.variants,
      "not-a-uuid",
    ]);
    expect([...(prices?.keys() ?? [])]).toEqual(live.variants);
  });

  it("is not callable as a guest, in a store context or in a business context", async () => {
    const s = await store();
    const lamp = await product(s.businessId, "Lamp", [1_000]);
    const b = await buyer(s, s.wholesaleId);
    const call = sql`select count(*)::int as n from app.trade_prices(${s.slug},
      ${b.businessId}::uuid, ${`{${lamp.variants[0]}}`}::uuid[])`;
    const [guest] = await asGuest((tx) => tx.execute<{ n: number }>(call));
    expect(guest!.n).toBe(0);
    const [inStore] = await withStore(s.slug, ({ tx }) => tx.execute<{ n: number }>(call));
    expect(inStore!.n).toBe(0);
    // The buyer's own workspace context (app.business_id set) does not count.
    const [inBusiness] = await withBusiness(b.businessId, b.userId, ({ tx }) =>
      tx.execute<{ n: number }>(call),
    );
    expect(inBusiness!.n).toBe(0);
  });

  it("refuses more than 200 variants in one call", async () => {
    const s = await store();
    const b = await buyer(s, s.wholesaleId);
    const ids = Array.from({ length: 201 }, () => randomUUID());
    await expect(
      asGuest((tx) =>
        tx.execute(sql`select * from app.trade_prices(${s.slug}, ${b.businessId}::uuid,
          ${`{${ids.join(",")}}`}::uuid[])`),
      ),
    ).rejects.toThrow();
    // The TypeScript side splits larger sets.
    expect(await storePrices(b.userId, s.slug, b.businessId, ids)).toBeNull();
  });
});

describe("tradeCatalogPage", () => {
  it("filters and sorts on the buyer's prices, with the total", async () => {
    const s = await store();
    // Retail order: cheap < middle < dear. Reseller entered prices reverse it.
    const cheap = await product(s.businessId, "Cheap", [1_000]);
    const middle = await product(s.businessId, "Middle", [2_000, 9_000]);
    const dear = await product(s.businessId, "Dear", [3_000]);
    await enter(s, s.resellerId, cheap.variants[0]!, 5_000);
    await enter(s, s.resellerId, middle.variants[0]!, 4_000);
    await enter(s, s.resellerId, dear.variants[0]!, 500);
    const b = await buyer(s, s.resellerId);
    const page = (filter: Partial<TradeCatalogFilter>) =>
      tradeCatalogPage(b.userId, s.slug, b.businessId, { ...allProducts, ...filter });

    const ascending = await page({ sort: "price_asc" });
    expect(ascending.rows).toEqual([
      { productId: dear.productId, lowPrice: 500, highPrice: 500 },
      { productId: middle.productId, lowPrice: 4_000, highPrice: 9_000 },
      { productId: cheap.productId, lowPrice: 5_000, highPrice: 5_000 },
    ]);
    expect(ascending.total).toBe(3);
    expect((await page({ sort: "price_desc" })).rows.map((row) => row.productId)).toEqual([
      cheap.productId,
      middle.productId,
      dear.productId,
    ]);
    const bounded = await page({ minPrice: 1_000, maxPrice: 4_500, sort: "price_asc" });
    expect(bounded.rows.map((row) => row.productId)).toEqual([middle.productId]);
    expect(bounded.total).toBe(1);
    const second = await page({ sort: "price_asc", limit: 2, offset: 2 });
    expect(second.rows.map((row) => row.productId)).toEqual([cheap.productId]);
    expect(second.total).toBe(3);
  });

  it("applies search, brand, featured, stock and active filters", async () => {
    const s = await store();
    const lamp = await product(s.businessId, "Floor lamp", [1_000], {
      brand: "Lumo",
      featured: true,
    });
    await product(s.businessId, "Desk", [1_000], { brand: "Oak", stock: 0 });
    await product(s.businessId, "Hidden lamp", [1_000], { status: "hidden" });
    const b = await buyer(s, s.wholesaleId);
    const ids = async (filter: Partial<TradeCatalogFilter>) =>
      (
        await tradeCatalogPage(b.userId, s.slug, b.businessId, { ...allProducts, ...filter })
      ).rows.map((row) => row.productId);
    expect(await ids({ search: "lamp" })).toEqual([lamp.productId]);
    expect(await ids({ brand: "lumo" })).toEqual([lamp.productId]);
    expect(await ids({ featuredOnly: true })).toEqual([lamp.productId]);
    expect(await ids({ inStock: true })).toEqual([lamp.productId]);
    expect((await ids({})).length).toBe(2);
  });

  it("gives nothing without approved access and refuses bad input", async () => {
    const s = await store();
    await product(s.businessId, "Lamp", [1_000]);
    const revoked = await buyer(s, null, "revoked");
    expect(await tradeCatalogPage(revoked.userId, s.slug, revoked.businessId, allProducts)).toEqual(
      { rows: [], total: 0 },
    );
    const approved = await buyer(s, s.wholesaleId);
    const stranger = await createBusiness({ name: "Stranger" });
    expect(
      await tradeCatalogPage(stranger.userId, s.slug, approved.businessId, allProducts),
    ).toEqual({ rows: [], total: 0 });
    await expect(
      tradeCatalogPage(approved.userId, s.slug, approved.businessId, {
        ...allProducts,
        sort: "name" as TradeCatalogFilter["sort"],
      }),
    ).rejects.toThrow();
    await expect(
      tradeCatalogPage(approved.userId, s.slug, approved.businessId, {
        ...allProducts,
        limit: 500,
      }),
    ).rejects.toThrow();
    // Straight to the database: nulls are refused rather than read as "all rows".
    const direct = (sort: string | null, size: number | null) =>
      withUser(approved.userId, ({ tx }) =>
        tx.execute(sql`select * from app.trade_catalog_page(${s.slug}, ${approved.businessId}::uuid,
          null, null, null, null, null, false, false, ${sort}, ${size}::int, 0)`),
      );
    await expect(direct(null, 24)).rejects.toThrow();
    await expect(direct("newest", null)).rejects.toThrow();
    expect(await direct("newest", 24)).toHaveLength(1);
  });

  it("gives nothing as a guest, in a store or business context, or for Retail", async () => {
    const s = await store();
    await product(s.businessId, "Lamp", [1_000]);
    const b = await buyer(s, s.wholesaleId);
    const call = sql`select count(*)::int as n from app.trade_catalog_page(${s.slug},
      ${b.businessId}::uuid, null, null, null, null, null, false, false, 'newest', 24, 0)`;
    const [guest] = await asGuest((tx) => tx.execute<{ n: number }>(call));
    expect(guest!.n).toBe(0);
    const [inStore] = await withStore(s.slug, ({ tx }) => tx.execute<{ n: number }>(call));
    expect(inStore!.n).toBe(0);
    const [inBusiness] = await withBusiness(b.businessId, b.userId, ({ tx }) =>
      tx.execute<{ n: number }>(call),
    );
    expect(inBusiness!.n).toBe(0);
    const [asBuyer] = await withUser(b.userId, ({ tx }) => tx.execute<{ n: number }>(call));
    expect(asBuyer!.n).toBe(1);

    // An approved record that somehow points at Retail gives nothing.
    const onRetail = await buyer(s, s.retailId);
    expect(
      await tradeCatalogPage(onRetail.userId, s.slug, onRetail.businessId, allProducts),
    ).toEqual({ rows: [], total: 0 });

    // A suspended store gives nothing to its approved buyer.
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${s.businessId}`,
    );
    const [suspended] = await withUser(b.userId, ({ tx }) => tx.execute<{ n: number }>(call));
    expect(suspended!.n).toBe(0);
  });
});
