import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { products, productVariants } from "@/modules/catalog/schema";
import { admin, createBusiness } from "@/test/tenancy";
import { readStorefrontSettings } from "@/modules/accounts/settings";
import { loadStore, loadStoreMark, loadStoreProduct } from "./queries";

// A guest; previews of a store that is not open are in viewing.test.ts.
vi.mock("@/lib/auth", () => ({ getAdminSession: async () => null }));

async function addProducts(businessId: string, active: number, hidden: number) {
  const rows = [
    ...Array.from({ length: active }, (_, index) => ({ businessId, name: `Active ${index}` })),
    ...Array.from({ length: hidden }, (_, index) => ({
      businessId,
      name: `Hidden ${index}`,
      status: "hidden" as const,
    })),
  ];
  if (rows.length === 0) return;
  const made = await admin().insert(products).values(rows).returning({ id: products.id });
  await admin()
    .insert(productVariants)
    .values(
      made.map((row, index) => ({
        businessId,
        productId: row.id,
        sku: `S${index}`,
        retailPrice: 100,
      })),
    );
  // A product without variants is not shown, so it is not counted.
  await admin().insert(products).values({ businessId, name: "No variants" });
}

describe("loadStoreMark", () => {
  it("returns only this store's logo and colour, and nothing once buyers can't open the store", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const logo = `${a.businessId}/${randomUUID()}.webp`;
    await admin().execute(
      sql`update businesses set logo_path = ${logo} where id = ${a.businessId}`,
    );
    expect(await loadStoreMark(a.slug)).toEqual({
      logoPath: logo,
      accent: readStorefrontSettings({}).accent,
    });
    expect((await loadStoreMark(b.slug))?.logoPath).toBeNull();
    await admin().execute(
      sql`update businesses set store_state = 'closed' where id = ${a.businessId}`,
    );
    expect(await loadStoreMark(a.slug)).toBeNull();
    expect(await loadStoreMark("no-such-store")).toBeNull();
  });
});

describe("loadStore", () => {
  it("returns the store's public profile and counts only its own active products", async () => {
    const a = await createBusiness({ name: "Store A" });
    const b = await createBusiness({ name: "Store B" });
    await admin().execute(
      sql`update businesses set city = 'Kandy', whatsapp = '+94771234567', legal_name = 'A (Pvt) Ltd',
          description = 'Phone accessories', settings = '{"storefront":{"accent":"teal"},"private":1}'
          where id = ${a.businessId}`,
    );
    await addProducts(a.businessId, 3, 2);
    await addProducts(b.businessId, 5, 0);

    const store = await loadStore(a.slug);
    expect(store).toEqual({
      id: a.businessId,
      slug: a.slug,
      name: "Store A",
      businessType: "wholesaler",
      city: "Kandy",
      address: null,
      whatsapp: "+94771234567",
      description: "Phone accessories",
      logoPath: null,
      storefront: readStorefrontSettings({ accent: "teal" }),
      productCount: 3,
      categories: [],
      checkout: { pickup: true, delivery: false, deliveryFee: 0, freeDeliveryOver: null },
      offersTrade: false,
      preview: false,
      demo: null,
    });
    // Private fields never reach a store page.
    expect(JSON.stringify(store)).not.toContain("Pvt");
    expect(JSON.stringify(store)).not.toContain("private");
    expect((await loadStore(b.slug))?.productCount).toBe(5);
  });

  it("falls back to default settings when stored settings are missing or invalid", async () => {
    const a = await createBusiness();
    expect((await loadStore(a.slug))?.storefront).toEqual(readStorefrontSettings({}));
    await admin().execute(
      sql`update businesses set settings = '{"storefront":{"accent":"neon"}}' where id = ${a.businessId}`,
    );
    expect((await loadStore(a.slug))?.storefront).toEqual(readStorefrontSettings({}));
    await admin().execute(
      sql`update businesses set settings = '{"storefront":"oops"}' where id = ${a.businessId}`,
    );
    expect((await loadStore(a.slug))?.storefront).toEqual(readStorefrontSettings({}));
  });

  it("returns null for unknown, malformed and suspended stores alike", async () => {
    const a = await createBusiness();
    await addProducts(a.businessId, 1, 0);
    expect((await loadStore(a.slug.toUpperCase()))?.id).toBe(a.businessId);
    expect(await loadStore("no-such-store")).toBeNull();
    expect(await loadStore("Bad Slug!")).toBeNull();
    expect(await loadStore("x".repeat(61))).toBeNull();
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(await loadStore(a.slug)).toBeNull();
  });
});

describe("loadStoreProduct", () => {
  it("returns the product in its own store only, and nothing once the store is suspended", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await addProducts(a.businessId, 1, 0);
    const [row] = await admin().execute<{ id: string }>(
      sql`select id from products where business_id = ${a.businessId} and name = 'Active 0'`,
    );
    const product = await loadStoreProduct(a.slug, row!.id);
    expect(product?.name).toBe("Active 0");
    // Stock numbers become a status before they leave the server.
    expect(Object.keys(product!.variants[0]!).sort()).toEqual(
      ["id", "options", "retailPrice", "sku", "stock"].sort(),
    );
    expect(await loadStoreProduct(b.slug, row!.id)).toBeNull();
    expect(await loadStoreProduct("Bad Slug!", row!.id)).toBeNull();
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(await loadStoreProduct(a.slug, row!.id)).toBeNull();
  });
});
