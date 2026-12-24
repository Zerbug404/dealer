import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { saveProductAction } from "@/modules/catalog/actions";
import { getProductForEdit } from "@/modules/catalog/products";
import { enteredPricesFor } from "./price-entries";
import { priceLists, prices } from "./schema";

// Entered prices saved with a product (M3 ticket 4), including cross-business
// checks (docs/rules/tenancy.md, rule 6).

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
      { businessId: business.businessId, name: "Retail", label: "Retail", isRetail: true },
      { businessId: business.businessId, name: "Reseller", label: "Reseller price" },
      {
        businessId: business.businessId,
        name: "Wholesale",
        label: "Wholesale",
        percentOffBp: 2_000,
      },
    ])
    .returning({ id: priceLists.id, name: priceLists.name });
  const id = (name: string) => lists.find((list) => list.name === name)!.id;
  return {
    ...business,
    retail: id("Retail"),
    reseller: id("Reseller"),
    wholesale: id("Wholesale"),
  };
}

const product = (variantPrices: Record<string, number> | undefined, sku = "LMP-1") => ({
  name: "Desk lamp",
  description: "",
  categoryId: null,
  brand: "",
  tag: "",
  unit: "piece",
  packSize: 1,
  minOrderQty: 1,
  status: "active",
  optionNames: [],
  variants: [
    {
      sku,
      barcode: "",
      options: {},
      retailPrice: 450_000,
      stockQty: null,
      lowStockLevel: null,
      ...(variantPrices ? { prices: variantPrices } : {}),
    },
  ],
});

async function storedPrices(businessId: string) {
  return admin()
    .select({ variantId: prices.variantId, listId: prices.priceListId, price: prices.price })
    .from(prices)
    .where(eq(prices.businessId, businessId));
}

describe("entered prices in the product form", () => {
  it("saves, changes, keeps and clears a variant's entered prices", async () => {
    const a = await seller();
    session.userId = a.userId;
    const created = await saveProductAction(a.slug, null, product({ [a.reseller]: 400_000 }));
    expect(created.ok).toBe(true);
    const productId = created.ok ? created.id : "";
    const [saved] = await storedPrices(a.businessId);
    expect(saved).toMatchObject({ listId: a.reseller, price: 400_000 });
    const variantId = saved!.variantId;
    expect(await enteredPricesFor(a.businessId, a.userId, [variantId])).toEqual(
      new Map([[variantId, { [a.reseller]: 400_000 }]]),
    );

    const version = async () =>
      (await getProductForEdit(a.businessId, a.userId, productId))!.version;

    // A new price list and a changed price.
    const changed = product({ [a.reseller]: 390_000, [a.wholesale]: 300_000 });
    changed.variants[0] = { ...changed.variants[0]!, id: variantId } as never;
    expect((await saveProductAction(a.slug, productId, changed, await version())).ok).toBe(true);
    expect((await storedPrices(a.businessId)).map((row) => [row.listId, row.price]).sort()).toEqual(
      [
        [a.reseller, 390_000],
        [a.wholesale, 300_000],
      ].sort(),
    );

    // Without prices (an older caller), entered prices stay.
    const untouched = product(undefined);
    untouched.variants[0] = { ...untouched.variants[0]!, id: variantId } as never;
    expect((await saveProductAction(a.slug, productId, untouched, await version())).ok).toBe(true);
    expect(await storedPrices(a.businessId)).toHaveLength(2);

    // An empty set clears them: the lists' rules apply again.
    const cleared = product({});
    cleared.variants[0] = { ...cleared.variants[0]!, id: variantId } as never;
    expect((await saveProductAction(a.slug, productId, cleared, await version())).ok).toBe(true);
    expect(await storedPrices(a.businessId)).toEqual([]);
  });

  it("staff enter prices like other product fields", async () => {
    const a = await seller();
    session.userId = await addMember(a.businessId, "staff");
    expect((await saveProductAction(a.slug, null, product({ [a.wholesale]: 350_000 }))).ok).toBe(
      true,
    );
    expect(await storedPrices(a.businessId)).toHaveLength(1);
  });

  it("refuses Retail, another business's list and an unknown list, and saves nothing", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = a.userId;
    const refused = {
      ok: false,
      error: "A price list was deleted, so nothing was saved. Check the prices and save again.",
    };
    for (const listId of [a.retail, b.reseller, crypto.randomUUID()]) {
      expect(await saveProductAction(a.slug, null, product({ [listId]: 100 }))).toEqual(refused);
    }
    expect(await storedPrices(a.businessId)).toEqual([]);
    expect(await storedPrices(b.businessId)).toEqual([]);
    const made = await admin().execute<{ n: number }>(
      sql`select count(*)::int as n from products where business_id = ${a.businessId}`,
    );
    expect(made[0]).toEqual({ n: 0 });
  });

  it("never writes prices for another business's variant id", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = b.userId;
    await saveProductAction(b.slug, null, product({ [b.reseller]: 400_000 }, "B-1"));
    const [bPrice] = await storedPrices(b.businessId);
    session.userId = a.userId;
    const created = await saveProductAction(a.slug, null, product({}));
    const productId = created.ok ? created.id : "";
    const forged = product({ [a.reseller]: 1 });
    forged.variants[0] = { ...forged.variants[0]!, id: bPrice!.variantId } as never;
    expect(await saveProductAction(a.slug, productId, forged)).toMatchObject({ ok: false });
    expect(await storedPrices(b.businessId)).toEqual([bPrice]);
    expect(await storedPrices(a.businessId)).toEqual([]);
  });

  it("refuses bad amounts", async () => {
    const a = await seller();
    session.userId = a.userId;
    for (const price of [-1, 1.5, 100_000_000_001]) {
      const result = await saveProductAction(a.slug, null, product({ [a.reseller]: price }));
      expect(result.ok).toBe(false);
    }
    expect(await storedPrices(a.businessId)).toEqual([]);
  });

  it("a member of A never reads B's entered prices", async () => {
    const a = await seller();
    const b = await seller();
    session.userId = b.userId;
    await saveProductAction(b.slug, null, product({ [b.reseller]: 400_000 }));
    const [bPrice] = await storedPrices(b.businessId);
    expect(await enteredPricesFor(a.businessId, a.userId, [bPrice!.variantId])).toEqual(new Map());
    await expect(enteredPricesFor(b.businessId, a.userId, [bPrice!.variantId])).rejects.toThrow();
  });
});
