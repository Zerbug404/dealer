import { describe, expect, it } from "vitest";
import type { ImportProduct, ImportProductFields } from "./import-rules";
import { shortUnitCount, unitSample, withFullUnits } from "./import-units";

const product = (line: number, fields: ImportProductFields, retailPrice?: number) =>
  ({
    line,
    name: `Product ${line}`,
    optionNames: [],
    fields,
    imageUrls: [],
    variants: [{ line, sku: `S${line}`, skuGenerated: false, options: {}, retailPrice }],
  }) satisfies ImportProduct;

describe("short units", () => {
  const products = [
    product(2, { unit: "Pcs" }),
    product(3, { unit: "NOS." }),
    product(4, { unit: "box" }),
    product(5, { brand: "Acme" }),
  ];
  it("are counted and written out as piece, leaving other units alone", () => {
    expect(shortUnitCount(products)).toBe(2);
    expect(withFullUnits(products).map((item) => item.fields)).toEqual([
      { unit: "piece" },
      { unit: "piece" },
      { unit: "box" },
      { brand: "Acme" },
    ]);
    // The file's own rows are not changed.
    expect(products[0]!.fields.unit).toBe("Pcs");
  });
});

describe("unitSample", () => {
  it("reads back a new product, with the unit chosen for the file", () => {
    const products = [product(2, {}, 500), product(3, { packSize: 6 }, 200_000)];
    expect(unitSample(products, new Set([3]), "box")).toEqual({
      name: "Product 3",
      price: 200_000,
      unit: "box",
      packSize: 6,
      minOrderQty: 1,
    });
  });
  it("reads back a saved product only when its rows say everything", () => {
    const saved = product(2, { unit: "piece", packSize: 12, minOrderQty: 24 }, 39_000);
    expect(unitSample([saved], new Set(), "piece")).toMatchObject({ packSize: 12, unit: "piece" });
    expect(unitSample([product(2, { unit: "piece" }, 39_000)], new Set(), "piece")).toBeNull();
    expect(unitSample([product(2, {})], new Set([2]), "piece")).toBeNull();
  });
});
