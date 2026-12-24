import { describe, expect, it } from "vitest";
import {
  describeChanges,
  draftOf,
  emptyVariant,
  mergeDrafts,
  sameDraft,
  valuesOf,
  type ProductDraft,
} from "./product-draft";
import type { EditableProduct } from "./products";

type Variant = EditableProduct["variants"][number];

const variant = (size: string, over: Partial<Variant> = {}): Variant => ({
  id: `id-${size}`,
  sku: `TS-${size}`,
  barcode: "",
  options: { Size: size },
  retailPrice: 100_000,
  stockQty: 10,
  lowStockLevel: null,
  prices: { dealer: 80_000 },
  ...over,
});

const stored = (over: Partial<EditableProduct> = {}): EditableProduct => ({
  id: "p",
  name: "T-shirt",
  description: "Cotton",
  categoryId: "clothing",
  brand: "",
  tag: "",
  unit: "piece",
  packSize: 1,
  minOrderQty: 1,
  status: "active",
  featured: false,
  optionNames: ["Size"],
  images: [],
  variants: [variant("S"), variant("M")],
  version: "v",
  ...over,
});
const simple = (over: Partial<Variant> = {}) =>
  stored({ optionNames: [], variants: [variant("S", { options: {}, ...over })] });

const names = {
  categories: { clothing: "Clothing", new: "New in" },
  priceLists: { dealer: "Dealer" },
};

/** Opens `before`, lets the person `edit` it while it becomes `after`, and merges. */
function merge(
  before: EditableProduct,
  after: EditableProduct,
  edit: (draft: ProductDraft) => void = () => {},
) {
  const mine = structuredClone(draftOf(before));
  edit(mine);
  return mergeDrafts(draftOf(before), mine, draftOf(after), names);
}
const sizes = (draft: ProductDraft) => draft.variants.map((item) => item.values.join("/"));

describe("sameDraft", () => {
  it("sees typing, and typing undone, but not an untouched empty price field", () => {
    const draft = draftOf(stored());
    expect(sameDraft(draft, draftOf(stored()))).toBe(true);
    expect(sameDraft(draftOf(null), draftOf(null))).toBe(true);
    const touched = structuredClone(draft);
    touched.variants[0]!.prices.reseller = "";
    expect(sameDraft(draft, touched)).toBe(true);
    touched.variants[0]!.prices.reseller = "5";
    expect(sameDraft(draft, touched)).toBe(false);
    expect(sameDraft(draft, { ...draft, name: "Tee" })).toBe(false);
    expect(sameDraft(draft, { ...draft, variants: draft.variants.slice(1) })).toBe(false);
  });
});

describe("describeChanges", () => {
  const changes = (after: EditableProduct, before = stored()) =>
    describeChanges(draftOf(before), draftOf(after), names);

  it("puts each change into words", () => {
    expect(
      changes(
        stored({
          status: "hidden",
          featured: true,
          brand: "Acme",
          categoryId: null,
          variants: [
            variant("S", { retailPrice: 110_050, stockQty: null, prices: {} }),
            variant("L"),
          ],
        }),
      ),
    ).toEqual([
      "Brand: empty is now Acme",
      "Category: Clothing is now no category",
      "Status: Active is now Hidden",
      "Now featured",
      "Retail price, size S: Rs 1,000 is now Rs 1,100.50",
      "Stock, size S: 10 is now empty",
      "Dealer price, size S: Rs 800 is now the list's rule",
      "Size L was added",
      "Size M was removed",
    ]);
  });

  it("leaves out the size when a product has no options, and names what is gone", () => {
    expect(changes(simple({ retailPrice: 5_000 }), simple())).toEqual([
      "Retail price: Rs 1,000 is now Rs 50",
    ]);
    const gone = { categories: {}, priceLists: {} };
    expect(
      describeChanges(
        draftOf(simple()),
        draftOf({ ...simple({ prices: {} }), categoryId: null }),
        gone,
      ),
    ).toEqual([
      "Category: a deleted category is now no category",
      "Deleted price list price: Rs 800 is now the list's rule",
    ]);
  });
});

describe("mergeDrafts", () => {
  it("takes the newest value where the person typed nothing, and keeps what they typed", () => {
    const after = stored({
      status: "hidden",
      variants: [variant("S", { retailPrice: 110_000, stockQty: 3 }), variant("M"), variant("L")],
    });
    const { draft, notes, remarks } = merge(stored(), after, (mine) => {
      mine.description = "Soft cotton";
      mine.variants[1]!.price = "1500";
    });
    const expected = draftOf(after);
    expected.description = "Soft cotton";
    expected.variants[1]!.price = "1500";
    expect(sameDraft(draft, expected)).toBe(true);
    expect(notes).toEqual({});
    expect(remarks).toEqual([]);
  });

  it("keeps the person's value and notes the other when both changed a field", () => {
    const after = stored({
      name: "Tee",
      packSize: 12,
      categoryId: "new",
      variants: [variant("S", { retailPrice: 110_000, prices: {} }), variant("M", { stockQty: 3 })],
    });
    const { draft, notes, marked } = merge(stored(), after, (mine) => {
      mine.name = "Shirt";
      mine.packSize = "6";
      mine.categoryId = "";
      mine.variants[0]!.price = "1200";
      mine.variants[0]!.prices.dealer = "900";
      mine.variants[1]!.stock = "";
    });
    expect(draft).toMatchObject({ name: "Shirt", packSize: "6", categoryId: "" });
    expect(draft.variants[0]).toMatchObject({ price: "1200", prices: { dealer: "900" } });
    expect(notes).toEqual({
      name: "Also changed to Tee",
      packSize: "Also changed to 12",
      categoryId: "Also changed to New in",
      "id-S.price": "Also changed to Rs 1,100",
      "id-S.prices.dealer": "Also changed to the list's rule",
      "id-M.stock": "Also changed to 3",
    });
    expect(marked).toEqual([
      "Name",
      "Pack size",
      "Category",
      "Retail price, size S",
      "Dealer price, size S",
      "Stock, size M",
    ]);
  });

  it("gives no note when both made the same change", () => {
    const after = stored({
      name: "Tee",
      status: "hidden",
      variants: [variant("S", { retailPrice: 110_000, stockQty: 1200 }), variant("M")],
    });
    const { notes, draft } = merge(stored(), after, (mine) => {
      mine.name = "Tee ";
      mine.status = "hidden";
      mine.variants[0]!.price = "1,100.00";
      mine.variants[0]!.stock = "1,200";
    });
    expect(notes).toEqual({});
    expect(draft.status).toBe("hidden");
  });

  it("keeps sizes each side added, and matches the same new size once", () => {
    const after = stored({ variants: [variant("S"), variant("M"), variant("L"), variant("XL")] });
    const { draft, notes } = merge(stored(), after, (mine) => {
      mine.variants.push(
        { ...emptyVariant(1), values: ["XS"], sku: "TS-XS", price: "900" },
        { ...emptyVariant(1), values: [" l"], sku: "TS-L", price: "1100", stock: "10" },
      );
    });
    expect(sizes(draft)).toEqual(["S", "M", "L", "XL", "XS"]);
    const [, , large, , small] = draft.variants;
    expect(large).toMatchObject({ id: "id-L", price: "1100" });
    expect(notes).toEqual({
      [`${large!.key}.price`]: "Also changed to Rs 1,000",
      [`${large!.key}.prices.dealer`]: "Also changed to Rs 800",
    });
    expect(small!.id).toBeUndefined();
  });

  it("drops a size the newest version removed, unless the person worked on it", () => {
    const after = stored({ variants: [variant("M")] });
    expect(sizes(merge(stored(), after).draft)).toEqual(["M"]);
    const { draft, remarks } = merge(stored(), after, (mine) => {
      mine.variants[0]!.price = "1200";
    });
    expect(sizes(draft)).toEqual(["M", "S"]);
    expect(draft.variants[1]).toMatchObject({ price: "1200" });
    expect(draft.variants[1]!.id).toBeUndefined();
    expect(remarks).toEqual(["Size S was removed, but you changed it. Saving adds it again."]);
  });

  it("keeps a size removed by the person removed, and says when it had changed", () => {
    const remove = (mine: ProductDraft) => void mine.variants.pop();
    expect(merge(stored(), stored({ name: "Tee" }), remove)).toMatchObject({
      draft: { variants: [{ id: "id-S" }] },
      remarks: [],
    });
    const after = stored({ variants: [variant("S"), variant("M", { stockQty: 3 })] });
    const { draft, remarks } = merge(stored(), after, remove);
    expect(sizes(draft)).toEqual(["S"]);
    expect(remarks).toEqual([
      "You removed size M, which changed since you opened this. Saving deletes it.",
    ]);
  });

  it("follows an option that was added, renamed or removed", () => {
    const two = stored({
      optionNames: ["Colour", "Size"],
      variants: ["S", "M"].map((size) => variant(size, { options: { Colour: "Red", Size: size } })),
    });
    const added = merge(stored(), two, (mine) => {
      mine.variants[0]!.values = ["Small"];
    });
    expect(added.draft.optionNames).toEqual(["Colour", "Size"]);
    expect(sizes(added.draft)).toEqual(["Red/Small", "Red/M"]);

    const renamed = stored({
      optionNames: ["Fit"],
      variants: ["S", "M"].map((size) => variant(size, { options: { Fit: size } })),
    });
    const both = merge(stored(), renamed, (mine) => {
      mine.optionNames = ["Sizes"];
    });
    expect(both.draft.optionNames).toEqual(["Sizes"]);
    expect(both.notes).toEqual({ "optionNames.0": "Also changed to Fit" });
    expect(sizes(both.draft)).toEqual(["S", "M"]);

    const removed = merge(two, stored(), (mine) => {
      mine.variants[0]!.values = ["Blue", "S"];
    });
    expect(sizes(removed.draft)).toEqual(["S", "M"]);
    expect(removed.remarks).toEqual(["The option Colour was removed, so this was not kept: Blue."]);
  });

  it("does not delete a new size because the person turned options off", () => {
    const off = (mine: ProductDraft) => {
      mine.optionNames = [];
      mine.variants = [{ ...mine.variants[0]!, values: [], price: "1200" }];
    };
    const unseen = stored({ variants: [variant("S"), variant("M"), variant("L")] });
    const { draft, remarks } = merge(stored(), unseen, off);
    expect(sizes(draft)).toEqual(["S", "M", "L"]);
    expect(draft.variants[0]!.price).toBe("1200");
    expect(remarks).toHaveLength(1);
    // Nothing unseen: their choice stays.
    const plain = merge(stored(), stored({ name: "Tee" }), off);
    expect(plain.draft).toMatchObject({ optionNames: [], variants: [{ id: "id-S" }] });
  });

  it("never leaves several variants without options", () => {
    const { draft, notes } = merge(stored(), simple(), (mine) => {
      mine.variants[1]!.price = "1200";
    });
    expect(draft.optionNames).toEqual(["Size"]);
    expect(sizes(draft)).toEqual(["S", "M"]);
    expect(notes).toEqual({ optionNames: "Also changed to none" });
    // One variant on both sides is the same one, even if it was replaced.
    const replaced = merge(simple(), simple({ id: "other" }), (mine) => {
      mine.variants[0]!.price = "1200";
    });
    expect(replaced.draft.variants).toMatchObject([{ id: "other", price: "1200" }]);
  });
});

describe("valuesOf", () => {
  it("sends the stored values back unchanged, without deleted price lists", () => {
    const { id, images, version, ...values } = stored();
    void [id, images, version];
    expect(valuesOf(draftOf(stored()), ["dealer"])).toEqual(values);
    expect(valuesOf(draftOf(stored()), []).variants[0]!.prices).toEqual({});
  });
});
