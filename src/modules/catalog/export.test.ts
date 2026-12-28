import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { businesses } from "@/modules/accounts/schema";
import { addProductPhoto, admin, createBusiness } from "@/test/tenancy";
import { exportProductsAction } from "./export-actions";
import { exportCsv } from "./export-file";
import { previewImportAction } from "./import-actions";
import { autoMap, checkImport, importBatches, type Sheet } from "./import-rules";
import { exportProductRows } from "./queries";
import { parseProductListQuery } from "./rules";
import { categories, products, productVariants } from "./schema";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://www.dealer.test" }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

beforeEach(() => {
  session.userId = null;
});

type Seller = Awaited<ReturnType<typeof createBusiness>>;

async function seed(seller: Seller) {
  const [category] = await admin()
    .insert(categories)
    .values({ businessId: seller.businessId, name: "Clothing", slug: "clothing" })
    .returning({ id: categories.id });
  const [tee] = await admin()
    .insert(products)
    .values({
      businessId: seller.businessId,
      name: "Tee",
      optionNames: ["Size", "Colour"],
      categoryId: category!.id,
      description: "Soft cotton,\nwashable",
      status: "hidden",
    })
    .returning({ id: products.id });
  // A second product with the same name stays separate on re-import (Group ID).
  const [tee2] = await admin()
    .insert(products)
    .values({ businessId: seller.businessId, name: "Tee", optionNames: ["Size", "Colour"] })
    .returning({ id: products.id });
  const [mug] = await admin()
    .insert(products)
    .values({ businessId: seller.businessId, name: "Mug", brand: "Acme", packSize: 6 })
    .returning({ id: products.id });
  await admin()
    .insert(productVariants)
    .values([
      {
        businessId: seller.businessId,
        productId: tee!.id,
        sku: "TEE-S-BLK",
        options: { Size: "S", Colour: "Black" },
        retailPrice: 150_050,
        stockQty: 4,
        lowStockLevel: 2,
      },
      {
        businessId: seller.businessId,
        productId: tee!.id,
        sku: "TEE-M-BLK",
        options: { Size: "M", Colour: "Black" },
        retailPrice: 150_000,
        position: 1,
      },
      {
        businessId: seller.businessId,
        productId: tee2!.id,
        sku: "TEE2-S-BLK",
        options: { Size: "S", Colour: "Black" },
        retailPrice: 99_900,
      },
      {
        businessId: seller.businessId,
        productId: mug!.id,
        sku: "MUG-1",
        retailPrice: 90_000,
        barcode: "123",
      },
    ]);
}

async function exportAs(seller: Seller, filters: Record<string, string> = {}) {
  session.userId = seller.userId;
  const result = await exportProductsAction(seller.slug, filters);
  if (!result.ok) throw new Error(result.error);
  expect(result.nextOffset).toBeNull();
  return result;
}

describe("export", () => {
  it("writes one row per variant in the import's columns", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const { headers, rows } = await exportAs(seller);
    expect(headers.slice(0, 3)).toEqual(["Group ID", "Product name", "SKU"]);
    const bySku = Object.fromEntries(
      rows.map((row) => [row[2], Object.fromEntries(headers.map((h, i) => [h, row[i]]))]),
    );
    expect(rows).toHaveLength(4);
    expect(bySku["TEE-S-BLK"]).toMatchObject({
      "Option 1 name": "Size",
      "Option 1 value": "S",
      "Option 2 name": "Colour",
      "Option 2 value": "Black",
      "Retail price": "1500.5",
      Stock: "4",
      "Low stock level": "2",
      Category: "Clothing",
      Status: "hidden",
      Description: "Soft cotton,\nwashable",
    });
    expect(bySku["MUG-1"]).toMatchObject({
      "Group ID": "",
      Barcode: "123",
      "Pack size": "6",
      Stock: "",
    });
  });

  it("imports back without changes", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const { headers, rows } = await exportAs(seller);
    const sheet: Sheet = {
      headers,
      rows: rows.map((cells, index) => ({ line: index + 2, cells })),
    };
    const checked = checkImport(sheet, autoMap(headers));
    expect(checked.errors).toEqual([]);
    for (const products of importBatches(checked.products)) {
      const preview = await previewImportAction(seller.slug, { mode: "upsert", products });
      expect(preview).toMatchObject({ ok: true });
      if (preview.ok) expect(preview.rows.every((row) => row.outcome === "unchanged")).toBe(true);
    }
    expect(exportCsv(headers, rows).split("\r\n")[0]).toContain('"Group ID","Product name","SKU"');
  });

  it("links to photos on DEALER, and says when some do not open", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const productOf = async (status: "active" | "hidden") => {
      const mine = and(eq(products.businessId, seller.businessId), eq(products.status, status));
      return (await admin().select().from(products).where(mine))[0]!.id;
    };
    const exported = () => exportProductsAction(seller.slug, {});
    session.userId = seller.userId;
    expect(await exported()).toMatchObject({ closedPhotoLinks: false });
    const photo = await addProductPhoto(seller.businessId, await productOf("active"));
    const open = await exported();
    expect(open).toMatchObject({ closedPhotoLinks: false });
    expect(open.ok && open.rows.flat()).toContain(`https://www.dealer.test/images/${photo}`);
    const hidden = await productOf("hidden");
    await addProductPhoto(seller.businessId, hidden);
    expect(await exported()).toMatchObject({ closedPhotoLinks: true });
    await admin().update(products).set({ images: [] }).where(eq(products.id, hidden));
    await admin()
      .update(businesses)
      .set({ storeState: "closed" })
      .where(eq(businesses.id, seller.businessId));
    expect(await exported()).toMatchObject({ closedPhotoLinks: true });
  });

  it("follows the list filters", async () => {
    const seller = await createBusiness();
    await seed(seller);
    expect((await exportAs(seller, { q: "mug" })).rows).toHaveLength(1);
    expect((await exportAs(seller, { status: "hidden" })).rows).toHaveLength(2);
    expect((await exportAs(seller, { stock: "untracked" })).rows.map((row) => row[2])).toEqual(
      expect.arrayContaining(["MUG-1", "TEE2-S-BLK"]),
    );
  });

  it("exports only the member's own business", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await seed(b);
    expect((await exportAs(a)).rows).toEqual([]);
    session.userId = a.userId;
    expect(await exportProductsAction(b.slug, {})).toEqual({
      ok: false,
      error: "This business was not found. Reload the page.",
    });
  });

  it("refuses odd filters and signed-out people", async () => {
    const seller = await createBusiness();
    session.userId = seller.userId;
    expect(await exportProductsAction(seller.slug, { q: "x".repeat(300) })).toMatchObject({
      ok: false,
    });
    expect(await exportProductsAction(seller.slug, "nope")).toMatchObject({ ok: false });
    session.userId = null;
    await expect(exportProductsAction(seller.slug, {})).rejects.toThrow("redirect:/sign-in");
  });

  it("pages large exports and counts products", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const query = parseProductListQuery({});
    const url = (path: string) => path;
    const limits = { maxRows: 10, pageRows: 3, pageBytes: 1_000_000 };
    const first = await exportProductRows(
      seller.businessId,
      seller.userId,
      query,
      url,
      [],
      0,
      limits,
    );
    expect(first).toMatchObject({
      tooMany: false,
      nextOffset: 3,
      totals: { rows: 4, products: 3 },
    });
    const second = await exportProductRows(
      seller.businessId,
      seller.userId,
      query,
      url,
      [],
      3,
      limits,
    );
    expect(second).toMatchObject({ tooMany: false, nextOffset: null, totals: null });
    const all = await exportAs(seller);
    if (first.tooMany || second.tooMany) throw new Error("unexpected");
    expect([...first.rows, ...second.rows]).toEqual(all.rows);
    expect(all.totals).toEqual({ rows: 4, products: 3 });

    const tight = { maxRows: 10, pageRows: 10, pageBytes: 1 };
    const small = await exportProductRows(
      seller.businessId,
      seller.userId,
      query,
      url,
      [],
      0,
      tight,
    );
    expect(small).toMatchObject({ tooMany: false, nextOffset: 1 });
    if (!small.tooMany) expect(small.rows).toHaveLength(1);

    const over = { maxRows: 3, pageRows: 10, pageBytes: 1_000_000 };
    expect(
      await exportProductRows(seller.businessId, seller.userId, query, url, [], 0, over),
    ).toEqual({
      tooMany: true,
    });
  });

  it("refuses unknown filters and bad offsets", async () => {
    const seller = await createBusiness();
    session.userId = seller.userId;
    expect(await exportProductsAction(seller.slug, { other: "x" })).toMatchObject({ ok: false });
    expect(await exportProductsAction(seller.slug, {}, -1)).toMatchObject({ ok: false });
    expect(await exportProductsAction(seller.slug, {}, 1.5)).toMatchObject({ ok: false });
    expect(await exportProductsAction(seller.slug, {}, 20_001)).toMatchObject({ ok: false });
  });
});
