import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { priceLists } from "@/modules/pricing/schema";
import { bulkProductsAction, saveProductAction } from "./actions";
import { exportProductsAction } from "./export-actions";
import { listProducts, variantRetailPrices } from "./queries";
import { parseProductListQuery } from "./rules";

// The products list filter by price list and the data behind price list columns
// (M3 ticket 4), with cross-business checks (docs/rules/tenancy.md, rule 6).

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://www.dealer.test" }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

const product = (name: string, sku: string, prices?: Record<string, number>) => ({
  name,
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
      retailPrice: 100_000,
      stockQty: null,
      lowStockLevel: null,
      ...(prices ? { prices } : {}),
    },
  ],
});

async function sellerWithProducts() {
  const business = await createBusiness();
  const [list] = await admin()
    .insert(priceLists)
    .values({ businessId: business.businessId, name: "Reseller", label: "Reseller" })
    .returning({ id: priceLists.id });
  session.userId = business.userId;
  const priced = await saveProductAction(
    business.slug,
    null,
    product("Lamp", `L-${business.slug}`, { [list!.id]: 90_000 }),
  );
  await saveProductAction(business.slug, null, product("Fan", `F-${business.slug}`));
  return { ...business, listId: list!.id, pricedId: priced.ok ? priced.id : "" };
}

describe("products list by price list", () => {
  it("shows only products with an entered price in the chosen list", async () => {
    const a = await sellerWithProducts();
    const all = await listProducts(a.businessId, a.userId, parseProductListQuery({}));
    expect(all.total).toBe(2);
    const entered = await listProducts(
      a.businessId,
      a.userId,
      parseProductListQuery({ list: a.listId }),
    );
    expect(entered.rows.map((row) => row.name)).toEqual(["Lamp"]);
    expect(entered.total).toBe(1);
  });

  it("another business's list id matches nothing", async () => {
    const a = await sellerWithProducts();
    const b = await sellerWithProducts();
    const result = await listProducts(
      a.businessId,
      a.userId,
      parseProductListQuery({ list: b.listId }),
    );
    expect(result).toEqual({ rows: [], total: 0 });
  });

  it("returns Retail prices only for this business's products", async () => {
    const a = await sellerWithProducts();
    const b = await sellerWithProducts();
    expect(await variantRetailPrices(a.businessId, a.userId, [a.pricedId])).toEqual([
      { productId: a.pricedId, variantId: expect.any(String), retailPrice: 100_000 },
    ]);
    expect(await variantRetailPrices(a.businessId, a.userId, [b.pricedId])).toEqual([]);
    await expect(variantRetailPrices(b.businessId, a.userId, [b.pricedId])).rejects.toThrow();
  });

  it("bulk edit and export by another business's list id change and return nothing", async () => {
    const a = await sellerWithProducts();
    const b = await sellerWithProducts();
    session.userId = a.userId;
    expect(
      await bulkProductsAction(
        a.slug,
        { kind: "filter", filters: { list: b.listId } },
        { kind: "status", status: "hidden" },
      ),
    ).toEqual({ ok: true, products: 0 });
    const bRows = await listProducts(b.businessId, b.userId, parseProductListQuery({}));
    expect(bRows.rows.every((row) => row.status === "active")).toBe(true);
    const exported = await exportProductsAction(a.slug, { list: b.listId });
    expect(exported).toMatchObject({ ok: true });
    expect(exported.ok && exported.rows.length).toBe(0);
    // A list id that is not a uuid is refused rather than widening to every product.
    expect((await exportProductsAction(a.slug, { list: "nope" })).ok).toBe(false);
  });

  it("exports one column per price list with entered prices only", async () => {
    const a = await sellerWithProducts();
    const b = await sellerWithProducts();
    // B's list has a different name, so a leak would show as an extra column.
    await admin().update(priceLists).set({ name: "Their list" }).where(eq(priceLists.id, b.listId));
    session.userId = a.userId;
    const exported = await exportProductsAction(a.slug, {});
    if (!exported.ok) throw new Error(exported.error);
    const column = exported.headers.indexOf("Price: Reseller");
    expect(column).toBe(exported.headers.length - 1);
    expect(exported.headers).not.toContain("Price: Their list");
    const bySku = Object.fromEntries(exported.rows.map((row) => [row[2], row[column]]));
    // The Fan has no entered price, so its cell stays empty and re-imports as "keep".
    expect(bySku).toEqual({ [`L-${a.slug}`]: "900", [`F-${a.slug}`]: "" });

    // Staff see and export prices too (product work).
    session.userId = await addMember(a.businessId, "staff");
    const asStaff = await exportProductsAction(a.slug, {});
    expect(asStaff.ok && asStaff.headers.at(-1)).toBe("Price: Reseller");
  });
});
