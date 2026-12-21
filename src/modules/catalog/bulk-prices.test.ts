import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { priceLists, prices } from "@/modules/pricing/schema";
import { bulkProductsAction, previewBulkPricesAction } from "./actions";
import { products, productVariants } from "./schema";

// Bulk changes to one price list's prices, with their preview (M3 ticket 5), and
// cross-business checks (docs/rules/tenancy.md, rule 6).

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

beforeEach(() => {
  session.userId = null;
});

async function seller() {
  const business = await createBusiness();
  const lists = await admin()
    .insert(priceLists)
    .values([
      { businessId: business.businessId, name: "Reseller", label: "Reseller" },
      {
        businessId: business.businessId,
        name: "Wholesale",
        label: "Wholesale",
        percentOffBp: 2000,
      },
    ])
    .returning({ id: priceLists.id, name: priceLists.name });
  // The test helper makes no Retail list; app.create_business does in the app.
  const [retail] = await admin()
    .insert(priceLists)
    .values({ businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true })
    .returning({ id: priceLists.id });
  const made = await admin()
    .insert(products)
    .values([
      { businessId: business.businessId, name: "Tee", optionNames: ["Size"] },
      { businessId: business.businessId, name: "Mug" },
    ])
    .returning({ id: products.id, name: products.name });
  const productId = (name: string) => made.find((row) => row.name === name)!.id;
  const variants = await admin()
    .insert(productVariants)
    .values([
      {
        businessId: business.businessId,
        productId: productId("Tee"),
        sku: "TEE-S",
        options: { Size: "S" },
        retailPrice: 10_000,
      },
      {
        businessId: business.businessId,
        productId: productId("Tee"),
        sku: "TEE-M",
        options: { Size: "M" },
        retailPrice: 12_000,
        position: 1,
      },
      {
        businessId: business.businessId,
        productId: productId("Mug"),
        sku: "MUG",
        retailPrice: 5_000,
      },
    ])
    .returning({ id: productVariants.id, sku: productVariants.sku });
  const variantId = (sku: string) => variants.find((row) => row.sku === sku)!.id;
  const listId = (name: string) => lists.find((row) => row.name === name)!.id;
  return {
    ...business,
    reseller: listId("Reseller"),
    wholesale: listId("Wholesale"),
    retail: retail!.id,
    tee: productId("Tee"),
    mug: productId("Mug"),
    variantId,
  };
}

async function entered(businessId: string, listId: string) {
  const rows = await admin()
    .select({ sku: productVariants.sku, price: prices.price })
    .from(prices)
    .innerJoin(productVariants, eq(productVariants.id, prices.variantId))
    .where(and(eq(prices.businessId, businessId), eq(prices.priceListId, listId)));
  return Object.fromEntries(rows.map((row) => [row.sku, row.price]));
}

describe("bulk price list changes", () => {
  it("previews and sets a price in a list for every variant of the selection", async () => {
    const a = await seller();
    session.userId = a.userId;
    await admin()
      .insert(prices)
      .values({
        businessId: a.businessId,
        priceListId: a.wholesale,
        variantId: a.variantId("MUG"),
        price: 4_500,
      });
    const selection = { kind: "ids", ids: [a.tee, a.mug] };
    const change = { kind: "listPrice", listId: a.wholesale, cents: 4_500 };

    // The Mug already has 4,500, so only the two Tee variants change, starting from
    // the list's 20 % off Retail.
    expect(await previewBulkPricesAction(a.slug, selection, change)).toEqual({
      ok: true,
      products: 2,
      prices: 2,
      sample: [
        { product: "Tee", variant: "Size: S", from: 8_000, to: 4_500 },
        { product: "Tee", variant: "Size: M", from: 9_600, to: 4_500 },
      ],
    });
    expect(await entered(a.businessId, a.wholesale)).toEqual({ MUG: 4_500 });

    expect(await bulkProductsAction(a.slug, selection, change)).toEqual({
      ok: true,
      products: 2,
      prices: 2,
    });
    expect(await entered(a.businessId, a.wholesale)).toEqual({
      "TEE-S": 4_500,
      "TEE-M": 4_500,
      MUG: 4_500,
    });
  });

  it("changes only entered prices by a percentage", async () => {
    const a = await seller();
    session.userId = a.userId;
    await admin()
      .insert(prices)
      .values({
        businessId: a.businessId,
        priceListId: a.reseller,
        variantId: a.variantId("TEE-M"),
        price: 11_000,
      });
    const selection = { kind: "filter", filters: {} };
    const change = { kind: "listPercent", listId: a.reseller, percent: -10 };
    expect(await previewBulkPricesAction(a.slug, selection, change)).toEqual({
      ok: true,
      products: 2,
      prices: 1,
      sample: [{ product: "Tee", variant: "Size: M", from: 11_000, to: 9_900 }],
    });
    expect(await bulkProductsAction(a.slug, selection, change)).toMatchObject({ prices: 1 });
    expect(await entered(a.businessId, a.reseller)).toEqual({ "TEE-M": 9_900 });
    // Retail is untouched.
    const [tee] = await admin()
      .select({ price: productVariants.retailPrice })
      .from(productVariants)
      .where(eq(productVariants.id, a.variantId("TEE-M")));
    expect(tee!.price).toBe(12_000);
  });

  it("lets staff change list prices, as product work", async () => {
    const a = await seller();
    const staff = await addMember(a.businessId, "staff");
    session.userId = staff;
    const change = { kind: "listPrice", listId: a.reseller, cents: 7_000 };
    expect(await bulkProductsAction(a.slug, { kind: "ids", ids: [a.mug] }, change)).toMatchObject({
      ok: true,
      prices: 1,
    });
    expect(await entered(a.businessId, a.reseller)).toEqual({ MUG: 7_000 });
  });

  it("refuses Retail, another business's list and malformed changes", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = a.userId;
    const selection = { kind: "ids", ids: [a.tee] };
    for (const listId of [a.retail, b.reseller]) {
      const change = { kind: "listPrice", listId, cents: 1 };
      const refused = {
        ok: false,
        error: "This price list was changed or deleted. Reload the page.",
      };
      expect(await previewBulkPricesAction(a.slug, selection, change)).toEqual(refused);
      expect(await bulkProductsAction(a.slug, selection, change)).toEqual(refused);
    }
    for (const change of [
      { kind: "listPrice", listId: "nope", cents: 1 },
      { kind: "listPrice", listId: a.reseller, cents: -1 },
      { kind: "listPercent", listId: a.reseller, percent: 0 },
      { kind: "listPercent", listId: a.reseller, percent: -100 },
      { kind: "status", status: "hidden" },
    ]) {
      expect(await previewBulkPricesAction(a.slug, selection, change)).toMatchObject({ ok: false });
    }
    expect(await entered(a.businessId, a.reseller)).toEqual({});
    expect(await entered(b.businessId, b.reseller)).toEqual({});
  });

  it("never changes or reveals another business's products", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = a.userId;
    await admin()
      .insert(prices)
      .values({
        businessId: b.businessId,
        priceListId: b.reseller,
        variantId: b.variantId("MUG"),
        price: 4_000,
      });
    const guessed = { kind: "ids", ids: [b.tee, b.mug] };
    const change = { kind: "listPercent", listId: a.reseller, percent: 50 };
    expect(await previewBulkPricesAction(a.slug, guessed, change)).toEqual({
      ok: true,
      products: 0,
      prices: 0,
      sample: [],
    });
    expect(
      await bulkProductsAction(a.slug, guessed, {
        kind: "listPrice",
        listId: a.reseller,
        cents: 1,
      }),
    ).toEqual({ ok: true, products: 0 });
    // Their list is refused even when nothing is selected.
    expect(
      await bulkProductsAction(a.slug, guessed, {
        kind: "listPrice",
        listId: b.reseller,
        cents: 1,
      }),
    ).toEqual({ ok: false, error: "This price list was changed or deleted. Reload the page." });

    // A filter selection reaches only this business's products.
    expect(
      await bulkProductsAction(
        a.slug,
        { kind: "filter", filters: {} },
        { kind: "listPrice", listId: a.reseller, cents: 3_000 },
      ),
    ).toMatchObject({ ok: true, products: 2, prices: 3 });
    expect(await entered(b.businessId, b.reseller)).toEqual({ MUG: 4_000 });
    expect(await entered(a.businessId, a.reseller)).toEqual({
      "TEE-S": 3_000,
      "TEE-M": 3_000,
      MUG: 3_000,
    });

    // A person outside the business cannot preview its prices at all.
    session.userId = b.userId;
    expect(await previewBulkPricesAction(a.slug, { kind: "filter", filters: {} }, change)).toEqual({
      ok: false,
      error: "This business was not found. Reload the page.",
    });
  });

  it("refuses a raise past the largest price", async () => {
    const a = await seller();
    session.userId = a.userId;
    await admin()
      .insert(prices)
      .values({
        businessId: a.businessId,
        priceListId: a.reseller,
        variantId: a.variantId("MUG"),
        price: 99_000_000_000,
      });
    expect(
      await bulkProductsAction(
        a.slug,
        { kind: "ids", ids: [a.mug] },
        { kind: "listPercent", listId: a.reseller, percent: 50 },
      ),
    ).toEqual({
      ok: false,
      error: "This raise makes a price too large. Use a smaller percentage.",
    });
    expect(await entered(a.businessId, a.reseller)).toEqual({ MUG: 99_000_000_000 });
  });
});
