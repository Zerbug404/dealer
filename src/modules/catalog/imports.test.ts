import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withBusiness } from "@/lib/tenancy";
import { admin, createBusiness } from "@/test/tenancy";
import { previewImportAction } from "./import-actions";
import { importBatchInput } from "./import-input";
import { planImportBatch } from "./imports";
import { autoMap, checkImport, importBatches, type Sheet } from "./import-rules";
import { categories, products, productVariants } from "./schema";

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

const headers = [
  "Name",
  "SKU",
  "Option 1 name",
  "Option 1 value",
  "Price",
  "Stock",
  "Category",
  "Brand",
];

function batchFor(rows: string[][], mode: "upsert" | "update_only" = "upsert") {
  const sheet: Sheet = { headers, rows: rows.map((cells, index) => ({ line: index + 2, cells })) };
  const checked = checkImport(sheet, autoMap(headers));
  expect(checked.errors).toEqual([]);
  const [products] = importBatches(checked.products);
  return { mode, products: products! };
}

type Seller = Awaited<ReturnType<typeof createBusiness>>;

async function seed(seller: Seller) {
  const [category] = await admin()
    .insert(categories)
    .values({ businessId: seller.businessId, name: "Cables", slug: "cables" })
    .returning({ id: categories.id });
  const [cable] = await admin()
    .insert(products)
    .values({
      businessId: seller.businessId,
      name: "USB-C cable",
      brand: "Anker",
      categoryId: category!.id,
    })
    .returning({ id: products.id });
  await admin().insert(productVariants).values({
    businessId: seller.businessId,
    productId: cable!.id,
    sku: "CAB-1",
    retailPrice: 119_000,
    stockQty: 10,
  });
  const [tee] = await admin()
    .insert(products)
    .values({ businessId: seller.businessId, name: "Tee", optionNames: ["Size"] })
    .returning({ id: products.id });
  await admin()
    .insert(productVariants)
    .values([
      {
        businessId: seller.businessId,
        productId: tee!.id,
        sku: "TEE-S",
        options: { Size: "S" },
        retailPrice: 150_000,
      },
      {
        businessId: seller.businessId,
        productId: tee!.id,
        sku: "TEE-M",
        options: { Size: "M" },
        retailPrice: 150_000,
      },
    ]);
}

async function preview(seller: Seller, batch: unknown) {
  session.userId = seller.userId;
  return previewImportAction(seller.slug, batch);
}

describe("import preview", () => {
  it("sorts rows into new, updated and unchanged by SKU, ignoring case", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const result = await preview(
      seller,
      batchFor([
        ["USB-C cable", "cab-1", "", "", "1190", "10", "cables", "Anker"],
        ["Tee", "TEE-S", "Size", "S", "1600", "", "", ""],
        ["Tee", "TEE-M", "size", "M", "", "", "", ""],
        ["Tee", "TEE-L", "Size", "L", "1650", "", "", ""],
        ["Mug", "MUG-1", "", "", "900", "", "Kitchen", ""],
      ]),
    );
    expect(result).toEqual({
      ok: true,
      rows: [
        { line: 2, outcome: "unchanged" },
        { line: 3, outcome: "updated" },
        { line: 4, outcome: "unchanged" },
        { line: 5, outcome: "new" },
        { line: 6, outcome: "new" },
      ],
    });
  });

  it("counts a product field change as an update and saves nothing", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const result = await preview(
      seller,
      batchFor([["USB-C cable", "CAB-1", "", "", "", "", "", "Ugreen"]]),
    );
    expect(result).toEqual({ ok: true, rows: [{ line: 2, outcome: "updated" }] });
    const [stored] = await admin()
      .select({ brand: products.brand })
      .from(products)
      .where(eq(products.businessId, seller.businessId))
      .orderBy(products.createdAt)
      .limit(1);
    expect(stored?.brand).toBe("Anker");
  });

  it("skips new SKUs when only updating, and needs a price for new products", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const rows = [
      ["Mug", "MUG-1", "", "", "900", "", "", ""],
      ["Plate", "PLATE-1", "", "", "", "", "", ""],
    ];
    expect(await preview(seller, batchFor(rows, "update_only"))).toEqual({
      ok: true,
      rows: [
        { line: 2, outcome: "skipped", message: "No product has this SKU yet." },
        { line: 3, outcome: "skipped", message: "No product has this SKU yet." },
      ],
    });
    expect(await preview(seller, batchFor(rows))).toEqual({
      ok: true,
      rows: [
        { line: 2, outcome: "new" },
        { line: 3, outcome: "error", message: "Add a Retail price for this new product." },
      ],
    });
  });

  it("explains option and product clashes with saved products", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const result = await preview(
      seller,
      batchFor([
        ["Tee", "TEE-S", "Colour", "Red", "", "", "", ""],
        ["USB-C cable", "CAB-1", "Length", "1 m", "", "", "", ""],
        ["Tee 2", "TEE-X", "Size", "S", "100", "", "", ""],
        ["Tee 2", "TEE-M", "Size", "M", "", "", "", ""],
      ]),
    );
    expect(result).toEqual({
      ok: true,
      rows: [
        {
          line: 2,
          outcome: "error",
          message: "Tee uses the options Size. Use the same option names.",
        },
        {
          line: 3,
          outcome: "error",
          message: "USB-C cable has no options. Leave the option columns empty for it.",
        },
        {
          line: 4,
          outcome: "error",
          message: "This product is also on row 2. Give its rows the same name and options.",
        },
        {
          line: 5,
          outcome: "error",
          message: "This product is also on row 2. Give its rows the same name and options.",
        },
      ],
    });
  });

  it("refuses new options that a saved product already has", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const result = await preview(
      seller,
      batchFor([
        ["Tee", "TEE-M", "Size", "M", "", "", "", ""],
        ["Tee", "TEE-X", "Size", "s", "100", "", "", ""],
      ]),
    );
    expect(result).toEqual({
      ok: true,
      rows: [
        { line: 2, outcome: "unchanged" },
        { line: 3, outcome: "error", message: "Tee already has these options on SKU TEE-S." },
      ],
    });
  });

  it("refuses a second product in the batch that resolves to the same saved product", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const result = await preview(
      seller,
      batchFor([
        ["Tee", "TEE-S", "Size", "S", "", "", "", ""],
        ["Tee again", "TEE-M", "Size", "M", "", "", "", ""],
      ]),
    );
    expect(result).toEqual({
      ok: true,
      rows: [
        { line: 2, outcome: "unchanged" },
        {
          line: 3,
          outcome: "error",
          message: "This product is also on row 2. Give its rows the same name and options.",
        },
      ],
    });
  });

  it("gives the file's unit to new products only", async () => {
    const seller = await createBusiness();
    await seed(seller);
    const batch = batchFor([
      ["USB-C cable", "CAB-1", "", "", "1190", "", "", ""],
      ["Soap", "SOAP-1", "", "", "2000", "", "", ""],
    ]);
    const { writes, rows } = await withBusiness(seller.businessId, seller.userId, (context) =>
      planImportBatch(context, importBatchInput.parse({ ...batch, newProductUnit: "box" })),
    );
    expect(rows.map((row) => row.outcome)).toEqual(["unchanged", "new"]);
    expect(writes.map((write) => write.changes.unit)).toEqual([undefined, "box"]);
    session.userId = seller.userId;
    const unsafe = { ...batch, newProductUnit: "x".repeat(21) };
    expect(await previewImportAction(seller.slug, unsafe)).toMatchObject({ ok: false });
  });

  it("handles option names that exist on every object", async () => {
    const seller = await createBusiness();
    const result = await preview(
      seller,
      batchFor([
        ["Odd", "ODD-1", "toString", "A", "100", "", "", ""],
        ["Odd", "ODD-2", "toString", "B", "100", "", "", ""],
      ]),
    );
    expect(result).toMatchObject({ ok: true, rows: [{ outcome: "new" }, { outcome: "new" }] });
  });

  it("refuses batches that skip the browser checks", async () => {
    const seller = await createBusiness();
    const good = batchFor([["Mug", "MUG-1", "", "", "900", "", "", ""]]);
    const variant = good.products[0]!.variants[0]!;
    const bad = [
      { ...good, mode: "replace" },
      { ...good, products: [] },
      { ...good, products: Array.from({ length: 251 }, () => good.products[0]) },
      { ...good, products: [{ ...good.products[0], extra: true }] },
      { ...good, products: [{ ...good.products[0], optionNames: ["__proto__"] }] },
      {
        ...good,
        products: [{ ...good.products[0], variants: [{ ...variant, retailPrice: 1.5 }] }],
      },
      { ...good, products: [{ ...good.products[0], variants: [{ ...variant, retailPrice: -1 }] }] },
      { ...good, products: [{ ...good.products[0], imageUrls: ["https://127.0.0.1/a.jpg"] }] },
      { ...good, products: [{ ...good.products[0], name: "x".repeat(201) }] },
      { ...good, products: [good.products[0], good.products[0]] },
      { ...good, products: [{ ...good.products[0], variants: [{ ...variant, sku: "A\u0000B" }] }] },
      { ...good, products: [{ ...good.products[0], name: "Mug\u202e" }] },
      { ...good, products: [{ ...good.products[0], fields: { brand: "A\nB" } }] },
    ];
    for (const batch of bad) {
      expect(await preview(seller, batch)).toEqual({
        ok: false,
        error: "Some rows could not be read. Upload the file again.",
      });
    }
  });

  it("sends signed-out people to sign in", async () => {
    await expect(previewImportAction("x", {})).rejects.toThrow("redirect:/sign-in");
  });
});

describe("import preview isolation", () => {
  it("never matches or reveals another business's SKUs", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await seed(b);
    const result = await preview(
      a,
      batchFor([
        ["Anything", "CAB-1", "", "", "100", "", "", ""],
        ["Tee", "TEE-S", "Colour", "Red", "100", "", "", ""],
      ]),
    );
    // B's SKUs and option names are invisible: both rows are new products for A.
    expect(result).toEqual({
      ok: true,
      rows: [
        { line: 2, outcome: "new" },
        { line: 3, outcome: "new" },
      ],
    });
  });

  it("cannot preview into another business through its store address", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    session.userId = a.userId;
    expect(
      await previewImportAction(b.slug, batchFor([["Mug", "M", "", "", "1", "", "", ""]])),
    ).toEqual({
      ok: false,
      error: "This business was not found. Reload the page.",
    });
  });
});

describe("importBatches", () => {
  it("keeps products whole and batches by row count", () => {
    const rows = Array.from({ length: 6 }, (_, index) => [
      `P${Math.floor(index / 3)}`,
      `S${index}`,
      "Size",
      String(index),
      "1",
      "",
      "",
      "",
    ]);
    const sheet: Sheet = {
      headers,
      rows: rows.map((cells, index) => ({ line: index + 2, cells })),
    };
    const batches = importBatches(checkImport(sheet, autoMap(headers)).products, 4);
    expect(batches.map((batch) => batch.map((product) => product.variants.length))).toEqual([
      [3],
      [3],
    ]);
    expect(batches[0]![0]!.variants[0]!.options).toEqual([["Size", "0"]]);
  });
});
