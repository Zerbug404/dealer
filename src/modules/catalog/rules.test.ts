import { describe, expect, it } from "vitest";
import {
  parsePercent,
  generateSku,
  likePattern,
  parseProductListQuery,
  productListSearch,
  normalizeSku,
  parseStatus,
  parseWholeNumber,
  skuKey,
  slugify,
  stockState,
  variantLabel,
} from "./rules";

describe("SKUs", () => {
  it("are compared without case or extra spaces", () => {
    expect(normalizeSku("  AB  12 ")).toBe("AB 12");
    expect(skuKey(" ab-12 ")).toBe(skuKey("AB-12"));
  });

  it("are generated from the name and options when missing", () => {
    expect(generateSku("Classic T-shirt", ["Red", "L"])).toBe("CLASSIC-T-SHIRT-RED-L");
    expect(generateSku("Café mug", ["½ l"])).toBe("CAFE-MUG-1-2-L");
  });

  it("stay different for names in other scripts, and the same on every run", () => {
    const pepper = generateSku("ගම්මිරිස්");
    expect(pepper).toMatch(/^ITEM-\w{8}$/);
    expect(generateSku(" ගම්මිරිස් ")).toBe(pepper);
    expect(generateSku("සීනි")).not.toBe(pepper);
    expect(generateSku("மிளகு")).not.toBe(pepper);
    // The readable part alone would be 100G for both.
    expect(generateSku("ගම්මිරිස් 100g")).toMatch(/^100G-\w{8}$/);
    expect(generateSku("ගම්මිරිස් 100g")).not.toBe(generateSku("සීනි 100g"));
    expect(generateSku("Shirt", ["රතු"])).not.toBe(generateSku("Shirt", ["නිල්"]));
  });

  it("stay different for long names that start the same", () => {
    const long = "Stainless steel insulated water bottle with a bamboo lid and carry strap";
    const skus = [
      generateSku(`${long} 500 ml`),
      generateSku(`${long} 750 ml`),
      generateSku(long, ["Red"]),
      generateSku(long, ["Blue"]),
      generateSku("x".repeat(200), ["y".repeat(50), "z".repeat(50)]),
    ];
    expect(new Set(skus).size).toBe(skus.length);
    for (const sku of skus) expect(sku.length).toBeLessThanOrEqual(60);
  });
});

describe("slugify", () => {
  it("makes URL-safe names", () => {
    expect(slugify("Kitchen & Dining")).toBe("kitchen-dining");
    expect(slugify("Café Crème")).toBe("cafe-creme");
    expect(slugify("!!!")).toBe("item");
  });
});

describe("cells", () => {
  it("reads whole numbers", () => {
    expect(parseWholeNumber("1,200")).toBe(1200);
    expect(parseWholeNumber(" ")).toBeNull();
    expect(parseWholeNumber(undefined)).toBeNull();
    expect(parseWholeNumber("2.5")).toBeNaN();
    expect(parseWholeNumber("-1")).toBeNaN();
  });

  it("reads status words", () => {
    expect(parseStatus("Yes")).toBe("active");
    expect(parseStatus("hidden")).toBe("hidden");
    expect(parseStatus("0")).toBe("hidden");
    expect(parseStatus("")).toBeNull();
    expect(parseStatus("maybe")).toBeUndefined();
  });
});

describe("variants", () => {
  it("label options in the product's order", () => {
    expect(variantLabel(["Size", "Colour"], { Colour: "Red", Size: "L" })).toBe(
      "Size: L, Colour: Red",
    );
    expect(variantLabel([], {})).toBe("");
  });

  it("have a stock state only when stock is tracked", () => {
    expect(stockState(null, 5)).toBe("untracked");
    expect(stockState(0, null)).toBe("out");
    expect(stockState(3, 5)).toBe("low");
    expect(stockState(10, 5)).toBe("in_stock");
  });
});

describe("parseProductListQuery", () => {
  it("uses defaults for an empty or hand-edited URL", () => {
    const defaults = {
      search: "",
      category: null,
      status: null,
      stock: null,
      priceList: null,
      page: 1,
      perPage: 25,
    };
    expect(parseProductListQuery({})).toEqual(defaults);
    expect(
      parseProductListQuery({
        category: "x'; drop table",
        status: "deleted",
        stock: "lots",
        list: "retail",
        page: "-3",
        per: "1000",
      }),
    ).toEqual(defaults);
  });

  it("reads valid filters", () => {
    const id = "6F9619FF-8B86-D011-B42D-00C04FC964FF";
    expect(
      parseProductListQuery({
        q: "  cable ",
        category: id,
        status: "hidden",
        stock: "low",
        list: id,
        page: "3",
        per: ["50", "100"],
      }),
    ).toEqual({
      search: "cable",
      category: id.toLowerCase(),
      status: "hidden",
      stock: "low",
      priceList: id.toLowerCase(),
      page: 3,
      perPage: 50,
    });
    expect(parseProductListQuery({ category: "none" }).category).toBe("none");
  });

  it("round-trips through productListSearch, leaving out defaults", () => {
    expect(productListSearch({ page: 1, perPage: 25 })).toBe("");
    const search = productListSearch({ search: "a b", status: "active", page: 2, perPage: 100 });
    expect(search).toBe("?q=a+b&status=active&per=100&page=2");
    const parsed = parseProductListQuery(Object.fromEntries(new URLSearchParams(search)));
    expect(parsed).toMatchObject({ search: "a b", status: "active", page: 2, perPage: 100 });
  });
});

describe("likePattern", () => {
  it("escapes wildcards", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("parsePercent", () => {
  it("reads whole and decimal percentages", () => {
    expect(parsePercent("10")).toBe(10);
    expect(parsePercent(" 12.5 % ")).toBe(12.5);
    expect(parsePercent("0.01")).toBe(0.01);
    expect(parsePercent("1000")).toBe(1000);
  });

  it("refuses anything else", () => {
    for (const text of ["", "-5", "1.234", "abc", "10000", "1e2", "5,5"]) {
      expect(parsePercent(text)).toBeNull();
    }
  });
});
