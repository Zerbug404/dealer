import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { admin, createBusiness } from "@/test/tenancy";
import { priceLists, prices } from "@/modules/pricing/schema";
import {
  finishImportAction,
  previewImportAction,
  saveImportBatchAction,
  startImportAction,
} from "./import-actions";
import {
  autoMap,
  autoMapLists,
  checkImport,
  importBatches,
  mappingProblems,
  type ImportMapping,
  type Sheet,
} from "./import-rules";
import { productVariants } from "./schema";

// Price list columns in imports (M3 ticket 5): an empty cell keeps the entered
// price, "-" removes it, lists are found by name inside the business only.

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

const headers = ["Name", "SKU", "Price", "Price: Reseller", "Wholesale price"];

function sheetOf(rows: string[][]): Sheet {
  return { headers, rows: rows.map((cells, index) => ({ line: index + 2, cells })) };
}

function mappingFor(listNames: string[]): ImportMapping {
  const mapping = autoMap(headers);
  return { ...mapping, lists: autoMapLists(headers, listNames, mapping) };
}

async function seller() {
  const business = await createBusiness();
  const lists = await admin()
    .insert(priceLists)
    .values([
      { businessId: business.businessId, name: "Reseller", label: "Reseller" },
      { businessId: business.businessId, name: "Wholesale", label: "Wholesale" },
    ])
    .returning({ id: priceLists.id, name: priceLists.name });
  const id = (name: string) => lists.find((row) => row.name === name)!.id;
  return { ...business, reseller: id("Reseller"), wholesale: id("Wholesale") };
}

type Seller = Awaited<ReturnType<typeof seller>>;

async function runImport(business: Seller, rows: string[][], listNames: string[]) {
  session.userId = business.userId;
  const checked = checkImport(sheetOf(rows), mappingFor(listNames));
  expect(checked.errors).toEqual([]);
  const started = await startImportAction(business.slug, {
    fileName: "prices.csv",
    mapping: { name: "Name", sku: "SKU" },
    mode: "upsert",
    totalRows: rows.length,
  });
  if (!started.ok) throw new Error(started.error);
  const results = [];
  for (const products of importBatches(checked.products)) {
    const saved = await saveImportBatchAction(business.slug, started.jobId, {
      mode: "upsert",
      products,
    });
    if (!saved.ok) throw new Error(saved.error);
    results.push(...saved.rows);
  }
  await finishImportAction(business.slug, started.jobId, 0);
  return results;
}

async function entered(businessId: string) {
  const rows = await admin()
    .select({ sku: productVariants.sku, list: priceLists.name, price: prices.price })
    .from(prices)
    .innerJoin(productVariants, eq(productVariants.id, prices.variantId))
    .innerJoin(priceLists, eq(priceLists.id, prices.priceListId))
    .where(eq(prices.businessId, businessId))
    .orderBy(productVariants.sku, priceLists.name);
  return rows.map((row) => `${row.sku} ${row.list} ${row.price}`);
}

describe("price list columns in the browser check", () => {
  it("matches list columns by header and reads prices, - and empty cells", () => {
    expect(autoMapLists(headers, ["Reseller", "Wholesale", "Dealer"], autoMap(headers))).toEqual({
      Reseller: 3,
      Wholesale: 4,
    });
    const checked = checkImport(
      sheetOf([
        ["Lamp", "L-1", "4500", "4,100", "-"],
        ["Fan", "F-1", "8000", "", "abc"],
      ]),
      mappingFor(["Reseller", "Wholesale"]),
    );
    expect(checked.products[0]!.variants[0]!.listPrices).toEqual([
      ["Reseller", 410_000],
      ["Wholesale", null],
    ]);
    expect(checked.errors).toEqual([
      {
        line: 3,
        message: 'Enter the Wholesale price as a number, such as 1250.50, or "-" to remove it.',
      },
    ]);
  });

  it("refuses a list column that shares a column with a field", () => {
    const mapping: ImportMapping = { ...autoMap(headers), lists: { Reseller: 2 } };
    expect(mappingProblems(headers, mapping)).toEqual([
      "Retail price and Price: Reseller use the same column.",
    ]);
  });
});

describe("saving price list columns", () => {
  it("sets prices on new and existing variants, keeps empty cells and removes -", async () => {
    const a = await seller();
    expect(
      await runImport(
        a,
        [
          ["Lamp", "L-1", "4500", "4100", "3600"],
          ["Fan", "F-1", "8000", "7000", ""],
        ],
        ["Reseller", "Wholesale"],
      ),
    ).toEqual([
      { line: 2, outcome: "new" },
      { line: 3, outcome: "new" },
    ]);
    expect(await entered(a.businessId)).toEqual([
      "F-1 Reseller 700000",
      "L-1 Reseller 410000",
      "L-1 Wholesale 360000",
    ]);

    // Second run: only a list price changes on the lamp, the fan loses its Reseller
    // price, and empty cells leave prices alone.
    expect(
      await runImport(
        a,
        [
          ["Lamp", "L-1", "4500", "", "3500"],
          ["Fan", "F-1", "8000", "-", ""],
        ],
        ["Reseller", "Wholesale"],
      ),
    ).toEqual([
      { line: 2, outcome: "updated" },
      { line: 3, outcome: "updated" },
    ]);
    expect(await entered(a.businessId)).toEqual(["L-1 Reseller 410000", "L-1 Wholesale 350000"]);

    // The same file again changes nothing.
    expect(
      await runImport(
        a,
        [
          ["Lamp", "L-1", "4500", "4100", "3500"],
          ["Fan", "F-1", "8000", "-", ""],
        ],
        ["Reseller", "Wholesale"],
      ),
    ).toEqual([
      { line: 2, outcome: "unchanged" },
      { line: 3, outcome: "unchanged" },
    ]);
  });

  it("never writes to another business's list, even with the same name", async () => {
    const a = await seller();
    const b = await seller();
    await admin()
      .update(priceLists)
      .set({ name: "Dealer" })
      .where(and(eq(priceLists.businessId, a.businessId), eq(priceLists.id, a.wholesale)));
    session.userId = a.userId;
    // "Wholesale" exists only at B now; "Reseller" exists at both.
    const rows = [["Lamp", "L-1", "4500", "4100", "3600"]];
    const checked = checkImport(sheetOf(rows), mappingFor(["Reseller", "Wholesale"]));
    const preview = await previewImportAction(a.slug, {
      mode: "upsert",
      products: importBatches(checked.products)[0]!,
    });
    expect(preview).toEqual({
      ok: true,
      rows: [
        {
          line: 2,
          outcome: "error",
          message:
            "There is no price list called Wholesale. Add it on the Price lists page, or leave its column out.",
        },
      ],
    });
    await runImport(
      a,
      rows.map((row) => [...row.slice(0, 4), ""]),
      ["Reseller", "Wholesale"],
    );
    expect(await entered(a.businessId)).toEqual(["L-1 Reseller 410000"]);
    expect(await entered(b.businessId)).toEqual([]);
  });

  it("refuses Retail as a price list column and malformed list prices", async () => {
    const a = await seller();
    await admin()
      .insert(priceLists)
      .values({ businessId: a.businessId, name: "Retail", label: "Retail", isRetail: true });
    session.userId = a.userId;
    const product = (listPrices: unknown) => ({
      mode: "upsert",
      products: [
        {
          line: 2,
          name: "Lamp",
          optionNames: [],
          fields: {},
          imageUrls: [],
          variants: [
            { line: 2, sku: "L-1", skuGenerated: false, options: [], retailPrice: 1, listPrices },
          ],
        },
      ],
    });
    // Names travel as pairs, so even "__proto__" is only an unknown list name.
    for (const name of ["Retail", "__proto__"]) {
      expect(await previewImportAction(a.slug, product([[name, 100]]))).toMatchObject({
        ok: true,
        rows: [{ line: 2, outcome: "error" }],
      });
    }
    for (const bad of [
      [["Reseller", -1]],
      [["Reseller", 1.5]],
      [
        ["Reseller", 1],
        ["reseller", 2],
      ],
      { Reseller: 1 },
    ]) {
      expect((await previewImportAction(a.slug, product(bad))).ok).toBe(false);
    }
  });
});
