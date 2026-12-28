import { eq, getTableColumns, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { deletePriceList, updatePriceList } from "@/modules/pricing/price-lists";
import { priceLists, prices } from "@/modules/pricing/schema";
import { saveProductAction } from "./actions";
import { applyBulkChange, type BulkChange } from "./bulk";
import { deleteCategory } from "./categories";
import { addProductImage } from "./images";
import { finishImportAction, saveImportBatchAction, startImportAction } from "./import-actions";
import { autoMap, checkImport, importBatches } from "./import-rules";
import { productVersion } from "./product-version";
import { getProductForEdit, type EditableProduct } from "./products";
import { categories, products, productVariants } from "./schema";
import type { ProductInput } from "./validation";

// Saving a product form that was opened before a newer change (decision 0029).

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

beforeEach(() => {
  session.userId = null;
});

const refusal = "This product changed while you had it open. Nothing was saved yet.";

/** What the form sends for a product as it shows it. */
function formOf({ id, images, version, ...values }: EditableProduct): ProductInput {
  void id;
  void images;
  void version;
  return structuredClone(values);
}

/** A seller with a T-shirt in S and M, one entered Dealer price and a category. */
async function shop() {
  const business = await createBusiness();
  const [dealer] = await admin()
    .insert(priceLists)
    .values({ businessId: business.businessId, name: "Dealer", label: "Dealer" })
    .returning({ id: priceLists.id });
  const [category] = await admin()
    .insert(categories)
    .values({ businessId: business.businessId, name: "Clothing", slug: "clothing" })
    .returning({ id: categories.id });
  session.userId = business.userId;
  const created = await saveProductAction(business.slug, null, {
    name: "T-shirt",
    description: "Cotton",
    categoryId: category!.id,
    brand: "",
    tag: "",
    unit: "piece",
    packSize: 1,
    minOrderQty: 1,
    status: "active",
    featured: false,
    optionNames: ["Size"],
    variants: ["S", "M"].map((size) => ({
      sku: `TS-${size}`,
      barcode: "",
      options: { Size: size },
      retailPrice: 100_000,
      stockQty: 10,
      lowStockLevel: null,
      prices: { [dealer!.id]: 80_000 },
    })),
  });
  if (!created.ok) throw new Error(created.error);
  const read = async () =>
    (await getProductForEdit(business.businessId, business.userId, created.id))!;
  const bulk = (change: BulkChange) =>
    applyBulkChange(
      business.businessId,
      business.userId,
      { kind: "ids", ids: [created.id] },
      change,
    );
  return {
    ...business,
    id: created.id,
    dealer: dealer!.id,
    category: category!.id,
    read,
    bulk,
    save: (input: unknown, version: string | null) =>
      saveProductAction(business.slug, created.id, input, version),
  };
}
type Shop = Awaited<ReturnType<typeof shop>>;

async function importCsv(seller: Shop, headers: string[], cells: string[]) {
  const checked = checkImport({ headers, rows: [{ line: 2, cells }] }, autoMap(headers));
  expect(checked.errors).toEqual([]);
  const started = await startImportAction(seller.slug, {
    fileName: "new.csv",
    mapping: { sku: "SKU" },
    mode: "upsert",
    totalRows: 1,
  });
  if (!started.ok) throw new Error(started.error);
  const [batch] = importBatches(checked.products, 250);
  const saved = await saveImportBatchAction(seller.slug, started.jobId, {
    mode: "upsert",
    products: batch!,
  });
  expect(saved).toMatchObject({ ok: true });
  await finishImportAction(seller.slug, started.jobId, 0);
}

describe("saving an outdated product form", () => {
  const newer: [string, (seller: Shop) => Promise<unknown>][] = [
    ["a raised Retail price", (s) => s.bulk({ kind: "percent", percent: 10 })],
    ["a changed list price", (s) => s.bulk({ kind: "listPrice", listId: s.dealer, cents: 70_000 })],
    ["a hidden product", (s) => s.bulk({ kind: "status", status: "hidden" })],
    ["a featured product", (s) => s.bulk({ kind: "featured", featured: true })],
    [
      "corrected stock, from an import",
      (s) =>
        importCsv(
          s,
          ["Name", "SKU", "Option 1 name", "Option 1 value", "Price", "Stock"],
          ["T-shirt", "TS-S", "Size", "S", "1000", "3"],
        ),
    ],
    [
      "a new size, from a colleague",
      async (s) => {
        const mine = session.userId;
        session.userId = await addMember(s.businessId, "staff");
        const product = await s.read();
        const form = formOf(product);
        form.variants.push({
          sku: "TS-L",
          barcode: "",
          options: { Size: "L" },
          retailPrice: 120_000,
          stockQty: 5,
          lowStockLevel: null,
          prices: { [s.dealer]: 90_000 },
        });
        expect(await s.save(form, product.version)).toMatchObject({ ok: true });
        session.userId = mine;
      },
    ],
    ["a deleted category", (s) => deleteCategory(s.businessId, s.userId, s.category)],
    ["a deleted price list", (s) => deletePriceList(s.businessId, s.userId, s.dealer)],
  ];

  it.each(newer)("changes nothing after %s, and returns the newest version", async (_, change) => {
    const seller = await shop();
    const opened = await seller.read();
    await change(seller);
    const latest = await seller.read();
    expect(latest.version).not.toBe(opened.version);

    const form = { ...formOf(opened), description: "Soft cotton" };
    expect(await seller.save(form, opened.version)).toEqual({ ok: false, error: refusal, latest });
    expect(await seller.read()).toEqual(latest);

    // The same edit on the newest version saves, and keeps the newer change.
    const again = { ...formOf(latest), description: "Soft cotton" };
    expect(await seller.save(again, latest.version)).toEqual({ ok: true, id: seller.id });
    const { version, ...saved } = await seller.read();
    expect(version).not.toBe(latest.version);
    expect({ ...saved, version: latest.version }).toEqual({
      ...latest,
      description: "Soft cotton",
    });
  });

  it("does not warn about a photo, a renamed price list or a price changed and changed back", async () => {
    const seller = await shop();
    const opened = await seller.read();
    await addProductImage(
      seller.businessId,
      seller.userId,
      seller.id,
      `${seller.businessId}/${seller.id}/${crypto.randomUUID()}.webp`,
    );
    await updatePriceList(seller.businessId, seller.userId, seller.dealer, {
      name: "Dealers",
      label: "Dealer price",
      percentOffBp: null,
      showRetailStrike: false,
    });
    await seller.bulk({ kind: "price", cents: 1 });
    await seller.bulk({ kind: "price", cents: 100_000 });
    const form = { ...formOf(opened), name: "Tee" };
    expect(await seller.save(form, opened.version)).toMatchObject({ ok: true });
    expect(await seller.read()).toMatchObject({ name: "Tee", images: [expect.any(String)] });
  });

  it("accepts the same save again after its answer was lost, with a new size", async () => {
    const seller = await shop();
    const opened = await seller.read();
    const form = formOf(opened);
    form.variants.push({
      ...form.variants[0]!,
      id: undefined,
      sku: "TS-L",
      options: { Size: "L" },
    });
    form.variants.shift();
    expect(await seller.save(form, opened.version)).toMatchObject({ ok: true });
    const saved = await seller.read();
    expect(await seller.save(form, opened.version)).toEqual({ ok: true, id: seller.id });
    expect(await seller.read()).toEqual(saved);
  });

  it("refuses an edit without a version, or with a made-up one", async () => {
    const seller = await shop();
    const form = { ...formOf(await seller.read()), name: "Tee" };
    for (const version of [null, "", "x", "x".repeat(500), 7 as never]) {
      expect(await seller.save(form, version)).toMatchObject({ ok: false, error: refusal });
    }
    expect((await seller.read()).name).toBe("T-shirt");
  });

  it("says when the product was deleted", async () => {
    const seller = await shop();
    const opened = await seller.read();
    await seller.bulk({ kind: "delete" });
    const result = await seller.save(formOf(opened), opened.version);
    expect(result).toEqual({
      ok: false,
      error:
        "This product no longer exists, so nothing was saved. Copy any text you need before you close this.",
    });
  });

  it("saves exactly one of two saves at the same instant", async () => {
    const seller = await shop();
    for (let round = 0; round < 15; round += 1) {
      const opened = await seller.read();
      const names = [`First ${round}`, `Second ${round}`];
      const results = await Promise.all(
        names.map((name) => seller.save({ ...formOf(opened), name }, opened.version)),
      );
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect((await seller.read()).name).toBe(names[results.findIndex((result) => result.ok)]);
    }
  });

  it("never loses a bulk price change made at the same instant", async () => {
    const seller = await shop();
    for (let round = 0; round < 15; round += 1) {
      const opened = await seller.read();
      const cents = 200_000 + round;
      await Promise.all([
        seller.save({ ...formOf(opened), description: `Round ${round}` }, opened.version),
        seller.bulk({ kind: "price", cents }),
      ]);
      expect((await seller.read()).variants.map((v) => v.retailPrice)).toEqual([cents, cents]);
    }
  });

  it("never loses a price an import saves at the same instant", async () => {
    const seller = await shop();
    const headers = ["Name", "SKU", "Option 1 name", "Option 1 value", "Price"];
    for (let round = 0; round < 10; round += 1) {
      const opened = await seller.read();
      const rupees = 2_000 + round;
      await Promise.all([
        seller.save({ ...formOf(opened), description: `Round ${round}` }, opened.version),
        importCsv(seller, headers, ["T-shirt", "TS-S", "Size", "S", String(rupees)]),
      ]);
      expect((await seller.read()).variants[0]!.retailPrice).toBe(rupees * 100);
    }
  });

  it("keeps a size that is being added while the form saves", async () => {
    const seller = await shop();
    const opened = await seller.read();
    await admin().transaction(async (tx) => {
      await tx.insert(productVariants).values({
        businessId: seller.businessId,
        productId: seller.id,
        sku: "TS-L",
        options: { Size: "L" },
        retailPrice: 120_000,
        position: 2,
      });
      const form = { ...formOf(opened), name: "Tee" };
      expect(await seller.save(form, opened.version)).toMatchObject({ ok: true });
    });
    expect((await seller.read()).variants.map((variant) => variant.sku)).toContain("TS-L");
  });

  it("gives another business nothing: no change, no newest version", async () => {
    const a = await shop();
    const opened = await a.read();
    const b = await shop();
    // B's member through B's own workspace, then through A's address.
    for (const slug of [b.slug, a.slug]) {
      const result = await saveProductAction(slug, a.id, formOf(opened), "outdated");
      expect(result.ok).toBe(false);
      expect(result).not.toHaveProperty("latest");
    }
    expect(await a.read()).toEqual(opened);
    const [entered] = await admin()
      .select({ n: sql<number>`count(*)::int` })
      .from(prices)
      .where(eq(prices.businessId, a.businessId));
    expect(entered!.n).toBe(2);
  });
});

describe("productVersion", () => {
  // Fails when a new column is neither part of the version nor listed here as
  // something the product form does not save.
  const notInForm = {
    products: ["id", "businessId", "images", "createdAt", "updatedAt"],
    variants: ["businessId", "productId", "position", "createdAt", "updatedAt"],
  };

  it("covers every field the form saves", async () => {
    const seller = await shop();
    const { id, images, version, ...values } = await seller.read();
    void [id, images];
    expect(productVersion(values)).toBe(version);
    expect(Object.keys(values).sort()).toEqual(
      [
        ...Object.keys(getTableColumns(products)).filter((k) => !notInForm.products.includes(k)),
        "variants",
      ].sort(),
    );
    expect(Object.keys(values.variants[0]!).sort()).toEqual(
      [
        ...Object.keys(getTableColumns(productVariants)).filter(
          (k) => !notInForm.variants.includes(k),
        ),
        "prices",
      ].sort(),
    );
    const seen = new Set([version]);
    for (const key of Object.keys(values)) {
      seen.add(productVersion({ ...values, [key]: key === "variants" ? [] : ["changed"] }));
    }
    for (const key of Object.keys(values.variants[0]!)) {
      const [first, ...rest] = values.variants;
      seen.add(productVersion({ ...values, variants: [{ ...first!, [key]: { x: 1 } }, ...rest] }));
    }
    expect(seen.size).toBe(
      1 + Object.keys(values).length + Object.keys(values.variants[0]!).length,
    );
  });

  it("does not depend on the order of options or prices", async () => {
    const seller = await shop();
    const product = await seller.read();
    const [first] = product.variants;
    const withKeys = (options: Record<string, string>, list: Record<string, number>) =>
      productVersion({ ...product, variants: [{ ...first!, options, prices: list }] });
    expect(withKeys({ A: "1", B: "2" }, { x: 1, y: 2 })).toBe(
      withKeys({ B: "2", A: "1" }, { y: 2, x: 1 }),
    );
  });
});
