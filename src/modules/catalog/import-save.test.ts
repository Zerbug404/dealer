import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { finishImportAction, saveImportBatchAction, startImportAction } from "./import-actions";
import { autoMap, checkImport, importBatches, type Sheet } from "./import-rules";
import { categories, importJobs, products, productVariants } from "./schema";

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

type Seller = Awaited<ReturnType<typeof createBusiness>>;

const headers = [
  "Name",
  "SKU",
  "Option 1 name",
  "Option 1 value",
  "Price",
  "Stock",
  "Category",
  "Brand",
  "Image URL",
];

function batchesFor(rows: string[][], mode: "upsert" | "update_only" = "upsert", size = 250) {
  const sheet: Sheet = { headers, rows: rows.map((cells, index) => ({ line: index + 2, cells })) };
  const checked = checkImport(sheet, autoMap(headers));
  expect(checked.errors).toEqual([]);
  return importBatches(checked.products, size).map((products) => ({ mode, products }));
}

async function runImport(
  seller: Seller,
  rows: string[][],
  mode: "upsert" | "update_only" = "upsert",
  size = 250,
) {
  session.userId = seller.userId;
  const started = await startImportAction(seller.slug, {
    fileName: "stock.xlsx",
    mapping: { name: "Name", sku: "SKU" },
    mode,
    totalRows: rows.length,
  });
  if (!started.ok) throw new Error(started.error);
  const results = [];
  for (const batch of batchesFor(rows, mode, size)) {
    const saved = await saveImportBatchAction(seller.slug, started.jobId, batch);
    if (!saved.ok) throw new Error(saved.error);
    results.push(saved);
  }
  expect(await finishImportAction(seller.slug, started.jobId, 0)).toEqual({ ok: true });
  return {
    jobId: started.jobId,
    rows: results.flatMap((result) => result.rows),
    images: results.flatMap((result) => result.images),
  };
}

async function catalog(seller: Seller) {
  const rows = await admin()
    .select({
      name: products.name,
      brand: products.brand,
      optionNames: products.optionNames,
      category: categories.name,
      sku: productVariants.sku,
      options: productVariants.options,
      price: productVariants.retailPrice,
      stock: productVariants.stockQty,
      position: productVariants.position,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(productVariants.businessId, seller.businessId))
    .orderBy(productVariants.sku);
  return rows;
}

const file = [
  [
    "Classic tee",
    "",
    "Size",
    "S",
    "1500",
    "10",
    "Clothing",
    "Acme",
    "https://cdn.example.com/tee.jpg",
  ],
  ["Classic tee", "", "Size", "M", "1650.50", "", "clothing", "", ""],
  ["USB-C cable", "CAB-1", "", "", "1,190", "200", "Cables", "Anker", ""],
];

describe("rows without a SKU", () => {
  const row = (name: string, price: string, option: [string, string] = ["", ""]) => [
    name,
    "",
    ...option,
    price,
    "",
    "",
    "",
    "",
  ];
  const long = "Stainless steel insulated water bottle with a bamboo lid and carry strap";

  it.each([
    ["Sinhala names", "ගම්මිරිස්", "සීනි"],
    ["Tamil names", "மிளகு", "சர்க்கரை"],
    ["long names that start the same", `${long} 500 ml`, `${long} 750 ml`],
  ])("keep products from separate files apart: %s", async (_, first, second) => {
    const seller = await createBusiness();
    await runImport(seller, [row(first, "450")]);
    const next = await runImport(seller, [row(second, "300")]);
    expect(next.rows).toEqual([{ line: 2, outcome: "new" }]);
    const again = await runImport(seller, [row(first, "475")]);
    expect(again.rows).toEqual([{ line: 2, outcome: "updated" }]);
    const saved = (await catalog(seller)).map(({ name, price }) => [name, price]);
    expect(new Map(saved as [string, number][])).toEqual(
      new Map([
        [first, 47_500],
        [second, 30_000],
      ]),
    );
  });

  it("never replace a product with another name, and say what to do", async () => {
    const seller = await createBusiness();
    await runImport(seller, [row("Cable 1.5", "100")]);
    const before = await catalog(seller);
    const { rows } = await runImport(seller, [row("Cable 1/5", "900"), row("Plug", "50")]);
    expect(rows).toEqual([
      {
        line: 2,
        outcome: "error",
        message:
          "This row has no SKU, and the one made from its name (CABLE-1-5) already belongs to Cable 1.5. Add a SKU to this row.",
      },
      { line: 3, outcome: "new" },
    ]);
    const after = await catalog(seller);
    expect(after.filter((item) => item.name !== "Plug")).toEqual(before);
    expect(after).toHaveLength(2);
  });

  it("never replace another option value of the same product", async () => {
    const seller = await createBusiness();
    await runImport(seller, [row("Bolt", "10", ["Size", "1/2"])]);
    const { rows } = await runImport(seller, [
      row("Bolt", "20", ["size", "1-2"]),
      row("Bolt", "30", ["size", "3"]),
    ]);
    expect(rows).toEqual([
      expect.objectContaining({
        outcome: "error",
        message: expect.stringContaining("already belongs to Bolt (Size: 1/2)"),
      }),
      { line: 3, outcome: "new" },
    ]);
    expect(await catalog(seller)).toEqual([
      expect.objectContaining({ options: { Size: "1/2" }, price: 1_000 }),
      expect.objectContaining({ options: { Size: "3" }, price: 3_000 }),
    ]);
    // The other row joined the saved product instead of making a second "Bolt".
    const bolts = await admin()
      .select({ id: products.id })
      .from(products)
      .where(eq(products.businessId, seller.businessId));
    expect(bolts).toHaveLength(1);
  });

  it("still update the same product when only letter case and spacing differ", async () => {
    const seller = await createBusiness();
    await runImport(seller, [row("Classic Tee", "10", ["Size", "L"])]);
    const { rows } = await runImport(seller, [row("classic  tee", "20", ["size", "l"])]);
    expect(rows).toEqual([{ line: 2, outcome: "updated" }]);
    expect(await catalog(seller)).toHaveLength(1);
  });
});

describe("saving an import", () => {
  it("creates products, variants and categories, and records the totals", async () => {
    const seller = await createBusiness();
    const result = await runImport(seller, file);
    expect(result.rows.map((row) => row.outcome)).toEqual(["new", "new", "new"]);
    expect(await catalog(seller)).toEqual([
      expect.objectContaining({
        sku: "CAB-1",
        name: "USB-C cable",
        category: "Cables",
        price: 119_000,
        stock: 200,
      }),
      expect.objectContaining({
        sku: "CLASSIC-TEE-M",
        optionNames: ["Size"],
        options: { Size: "M" },
        category: "Clothing",
        brand: "Acme",
        price: 165_050,
        stock: null,
        position: 1,
      }),
      expect.objectContaining({ sku: "CLASSIC-TEE-S", options: { Size: "S" }, position: 0 }),
    ]);
    expect(result.images).toEqual([
      { productId: expect.any(String), imageUrls: ["https://cdn.example.com/tee.jpg"] },
    ]);
    const [job] = await admin().select().from(importJobs).where(eq(importJobs.id, result.jobId));
    expect(job).toMatchObject({
      status: "done",
      createdBy: seller.userId,
      totalRows: 3,
      createdCount: 3,
      updatedCount: 0,
      failedCount: 0,
      mapping: { name: "Name", sku: "SKU" },
    });
    expect(job?.finishedAt).toBeInstanceOf(Date);
  });

  it("running the same file again changes nothing", async () => {
    const seller = await createBusiness();
    await runImport(seller, file);
    const before = await catalog(seller);
    const again = await runImport(seller, file);
    expect(again.rows.map((row) => row.outcome)).toEqual(["unchanged", "unchanged", "unchanged"]);
    expect(await catalog(seller)).toEqual(before);
    const count = await admin()
      .select()
      .from(categories)
      .where(eq(categories.businessId, seller.businessId));
    expect(count).toHaveLength(2);
  });

  it("asks for image links only for products that have no photos yet", async () => {
    const seller = await createBusiness();
    const first = await runImport(seller, file);
    const productId = first.images[0]!.productId;
    // Still no photos (the links were not fetched): the next run asks again.
    expect((await runImport(seller, file)).images).toEqual(first.images);
    await admin()
      .update(products)
      .set({ images: [`${seller.businessId}/${productId}/${crypto.randomUUID()}.webp`] })
      .where(eq(products.id, productId));
    expect((await runImport(seller, file)).images).toEqual([]);
  });

  it("updates only what changed and keeps values for empty cells", async () => {
    const seller = await createBusiness();
    await runImport(seller, file);
    const result = await runImport(seller, [
      ["Classic tee", "", "Size", "S", "1550", "", "", "", ""],
      ["Classic tee", "", "Size", "L", "1700", "", "", "", ""],
      ["USB-C cable", "CAB-1", "", "", "", "150", "", "", ""],
    ]);
    expect(result.rows.map((row) => row.outcome)).toEqual(["updated", "new", "updated"]);
    const rows = await catalog(seller);
    expect(rows.map((row) => [row.sku, row.price, row.stock, row.category])).toEqual([
      ["CAB-1", 119_000, 150, "Cables"],
      ["CLASSIC-TEE-L", 170_000, null, "Clothing"],
      ["CLASSIC-TEE-M", 165_050, null, "Clothing"],
      ["CLASSIC-TEE-S", 155_000, 10, "Clothing"],
    ]);
    expect(rows.find((row) => row.sku === "CLASSIC-TEE-L")?.position).toBe(2);
  });

  it("skips new SKUs when only updating", async () => {
    const seller = await createBusiness();
    await runImport(seller, [file[2]!]);
    const result = await runImport(
      seller,
      [
        ["USB-C cable", "CAB-1", "", "", "999", "", "", "", ""],
        ["Mug", "MUG-1", "", "", "900", "", "", "", ""],
      ],
      "update_only",
    );
    expect(result.rows.map((row) => row.outcome)).toEqual(["updated", "skipped"]);
    expect((await catalog(seller)).map((row) => row.sku)).toEqual(["CAB-1"]);
    const [job] = await admin().select().from(importJobs).where(eq(importJobs.id, result.jobId));
    expect(job).toMatchObject({ updatedCount: 1, skippedCount: 1 });
  });

  it("saves across several batches", async () => {
    const seller = await createBusiness();
    const rows = Array.from({ length: 12 }, (_, index) => [
      `Product ${index}`,
      `P-${index}`,
      "",
      "",
      "100",
      "",
      `Category ${index % 3}`,
      "",
      "",
    ]);
    const result = await runImport(seller, rows, "upsert", 5);
    expect(result.rows).toHaveLength(12);
    expect(await catalog(seller)).toHaveLength(12);
  });

  it("refuses a batch for a finished import or a different mode", async () => {
    const seller = await createBusiness();
    const { jobId } = await runImport(seller, [file[2]!]);
    const [batch] = batchesFor([file[2]!]);
    expect(await saveImportBatchAction(seller.slug, jobId, batch)).toEqual({
      ok: false,
      error: "This import was not found. Start again.",
    });
    const started = await startImportAction(seller.slug, {
      fileName: "a.csv",
      mapping: {},
      mode: "update_only",
      totalRows: 1,
    });
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(await saveImportBatchAction(seller.slug, started.jobId, batch)).toMatchObject({
        ok: false,
      });
    }
  });

  it("keeps stored option letter case when only the price changes", async () => {
    const seller = await createBusiness();
    await runImport(seller, [file[0]!]);
    const result = await runImport(seller, [
      ["Classic tee", "CLASSIC-TEE-S", "size", "s", "1600", "", "", "", ""],
    ]);
    expect(result.rows.map((row) => row.outcome)).toEqual(["updated"]);
    const [row] = await catalog(seller);
    expect(row).toMatchObject({ options: { Size: "S" }, price: 160_000 });
  });

  it("explains rows whose new category would pass the category limit", async () => {
    const seller = await createBusiness();
    await admin()
      .insert(categories)
      .values(
        Array.from({ length: 200 }, (_, index) => ({
          businessId: seller.businessId,
          name: `C${index}`,
          slug: `c${index}`,
          position: index,
        })),
      );
    const result = await runImport(seller, [
      ["Mug", "MUG-1", "", "", "900", "", "Kitchen", "", ""],
      ["Plate", "PLATE-1", "", "", "900", "", "c5", "", ""],
    ]);
    expect(result.rows).toEqual([
      {
        line: 2,
        outcome: "error",
        message: "You have 200 categories, the most allowed. Use an existing one.",
      },
      { line: 3, outcome: "new" },
    ]);
    expect((await catalog(seller)).map((row) => [row.sku, row.category])).toEqual([
      ["PLATE-1", "C5"],
    ]);
  });

  it("does not let another member add to someone else's running import", async () => {
    const seller = await createBusiness();
    session.userId = seller.userId;
    const started = await startImportAction(seller.slug, {
      fileName: "a.csv",
      mapping: {},
      mode: "upsert",
      totalRows: 1,
    });
    if (!started.ok) throw new Error("start failed");
    session.userId = await addMember(seller.businessId, "staff");
    const [batch] = batchesFor([file[2]!]);
    expect(await saveImportBatchAction(seller.slug, started.jobId, batch)).toMatchObject({
      ok: false,
    });
    expect(await finishImportAction(seller.slug, started.jobId, 0)).toMatchObject({ ok: false });
    expect(await catalog(seller)).toEqual([]);
  });

  it("never records more failed rows than the file had", async () => {
    const seller = await createBusiness();
    session.userId = seller.userId;
    const started = await startImportAction(seller.slug, {
      fileName: "a.csv",
      mapping: {},
      mode: "upsert",
      totalRows: 3,
    });
    if (!started.ok) throw new Error("start failed");
    expect(await finishImportAction(seller.slug, started.jobId, 5000)).toEqual({ ok: true });
    const [job] = await admin().select().from(importJobs).where(eq(importJobs.id, started.jobId));
    expect(job?.failedCount).toBe(3);
  });

  it("refuses tampered start input", async () => {
    const seller = await createBusiness();
    session.userId = seller.userId;
    for (const input of [
      { fileName: "", mapping: {}, mode: "upsert", totalRows: 1 },
      { fileName: "a", mapping: { evil: "x" }, mode: "upsert", totalRows: 1 },
      { fileName: "a", mapping: {}, mode: "replace", totalRows: 1 },
      { fileName: "a", mapping: {}, mode: "upsert", totalRows: 99_999 },
    ]) {
      expect(await startImportAction(seller.slug, input)).toMatchObject({ ok: false });
    }
  });
});

describe("import isolation", () => {
  it("cannot save into, finish or start another business's import", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    session.userId = b.userId;
    const bJob = await startImportAction(b.slug, {
      fileName: "b.csv",
      mapping: {},
      mode: "upsert",
      totalRows: 1,
    });
    if (!bJob.ok) throw new Error("start failed");
    const [batch] = batchesFor([file[2]!]);
    const notFound = { ok: false, error: "This import was not found. Start again." };

    session.userId = a.userId;
    // A's own store address with B's import id.
    expect(await saveImportBatchAction(a.slug, bJob.jobId, batch)).toEqual(notFound);
    expect(await finishImportAction(a.slug, bJob.jobId, 0)).toEqual(notFound);
    // B's store address.
    expect(await saveImportBatchAction(b.slug, bJob.jobId, batch)).toEqual(notFound);
    expect(
      await startImportAction(b.slug, { fileName: "x", mapping: {}, mode: "upsert", totalRows: 1 }),
    ).toEqual(notFound);

    expect(await catalog(b)).toEqual([]);
    const [job] = await admin().select().from(importJobs).where(eq(importJobs.id, bJob.jobId));
    expect(job).toMatchObject({ status: "running", createdCount: 0 });
  });

  it("updates only the importing business's product when both have the same SKU", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await runImport(b, [file[2]!]);
    await runImport(a, [["Cable A", "CAB-1", "", "", "500", "", "", "", ""]]);
    const [bCable] = await admin()
      .select({ name: products.name, price: productVariants.retailPrice })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(productVariants.businessId, b.businessId), eq(productVariants.sku, "CAB-1")));
    expect(bCable).toEqual({ name: "USB-C cable", price: 119_000 });
    expect((await catalog(a)).map((row) => [row.name, row.price])).toEqual([["Cable A", 50_000]]);
  });
});
