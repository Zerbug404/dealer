import { describe, expect, it } from "vitest";
import {
  addLeftOut,
  addValue,
  leftOutCount,
  optionValues,
  removeOptionValues,
  removeValue,
  renameValue,
  splitValues,
} from "./combinations";
import { emptyVariant, type VariantDraft } from "./product-draft";

const variant = (values: string[], over: Partial<VariantDraft> = {}): VariantDraft => ({
  ...emptyVariant(),
  values,
  ...over,
});
const names = (variants: VariantDraft[]) => variants.map(({ values }) => values.join("/"));
const add = (variants: VariantDraft[], index: number, ...values: string[]) =>
  values.reduce((current, value) => addValue(current, index, value).variants, variants);

describe("combinations", () => {
  it("makes every combination from values typed once", () => {
    const sizes = add([variant(["", ""], { sku: "PAN", stock: "4" })], 0, "S", "M");
    expect(names(sizes)).toEqual(["S/", "M/"]);
    const all = add(sizes, 1, "Red", "Black");
    expect(names(all)).toEqual(["S/Red", "S/Black", "M/Red", "M/Black"]);
    // What was typed before the values stays on the first one.
    expect(all[0]).toMatchObject({ sku: "PAN", stock: "4" });
    expect(all[1]).toMatchObject({ sku: "", stock: "" });
    expect(optionValues(all, 1)).toEqual(["Red", "Black"]);
  });

  it("keeps stored variants when a value or an option is added", () => {
    const stored = [
      variant(["S"], { id: "1", price: "100" }),
      variant(["M"], { id: "2", price: "100" }),
    ];
    const more = add(stored, 0, "L");
    expect(more.map(({ id, price }) => [id, price])).toEqual([
      ["1", "100"],
      ["2", "100"],
      // All cost the same, so the new one starts with that price too.
      [undefined, "100"],
    ]);
    const colours = more.map((item) => ({ ...item, values: [...item.values, ""] }));
    expect(add(colours, 1, "Red").map(({ id }) => id)).toEqual(["1", "2", undefined]);
    const apart = [variant(["S"], { price: "100" }), variant(["M"], { price: "120" })];
    expect(add(apart, 0, "L")[2]!.price).toBe("");
  });

  it("refuses a value that is there, in any case, and more than 100 combinations", () => {
    const variants = [variant(["S"])];
    expect(addValue(variants, 0, " s")).toEqual({
      variants,
      problem: " s is already there.",
      duplicate: true,
    });
    const many = add([variant(["", ""])], 0, ...Array.from({ length: 60 }, (_, i) => `v${i}`));
    const one = add(many, 1, "Red");
    const full = addValue(one, 1, "Black");
    expect(full.problem).toContain("up to 100");
    expect(full.variants).toHaveLength(60);
  });

  it("renames a value everywhere without losing its variants", () => {
    const variants = [variant(["S", "Red"], { id: "1" }), variant(["S", "Blue"], { id: "2" })];
    const next = renameValue(variants, 0, "S", "Small").variants;
    expect(names(next)).toEqual(["Small/Red", "Small/Blue"]);
    expect(next.map(({ id }) => id)).toEqual(["1", "2"]);
    expect(renameValue(variants, 1, "Red", "blue").problem).toBeTruthy();
    // Only the letters' case changes.
    expect(names(renameValue(variants, 1, "Red", "red").variants)).toEqual(["S/red", "S/Blue"]);
  });

  it("removes a value with its variants, but always leaves one variant", () => {
    const variants = add([variant(["", ""])], 0, "S", "M");
    const all = add(variants, 1, "Red", "Black");
    expect(names(removeValue(all, 1, "Red"))).toEqual(["S/Black", "M/Black"]);
    const single = [variant(["S"], { sku: "A" })];
    expect(removeValue(single, 0, "S")).toMatchObject([{ values: [""], sku: "A" }]);
  });

  it("keeps the first of the variants that become the same without an option", () => {
    const all = add(add([variant(["", ""])], 0, "S", "M"), 1, "Red", "Black");
    expect(names(removeOptionValues(all, 1))).toEqual(["S", "M"]);
  });

  it("offers the combinations that were left out", () => {
    const some = [variant(["S", "Red"], { id: "1" }), variant(["M", "Black"], { id: "2" })];
    expect(leftOutCount(some)).toBe(2);
    expect(names(addLeftOut(some))).toEqual(["S/Red", "S/Black", "M/Red", "M/Black"]);
    expect(leftOutCount([variant(["S", ""])])).toBe(0);
    // A new value doesn't bring them back on its own.
    expect(names(add(some, 0, "L"))).toEqual(["S/Red", "M/Black", "L/Red", "L/Black"]);
  });

  it("reads a pasted list, keeping a comma inside a number", () => {
    expect(splitValues("S, M,L\n1,5 m; ")).toEqual(["S", "M", "L", "1,5 m"]);
  });
});
