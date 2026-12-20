import { describe, expect, it } from "vitest";
import {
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
    expect(generateSku("ගම්මිරිස්")).toBe("ITEM");
    expect(generateSku("x".repeat(100)).length).toBeLessThanOrEqual(60);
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
      page: 1,
      perPage: 25,
    };
    expect(parseProductListQuery({})).toEqual(defaults);
    expect(
      parseProductListQuery({
        category: "x'; drop table",
        status: "deleted",
        stock: "lots",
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
        page: "3",
        per: ["50", "100"],
      }),
    ).toEqual({
      search: "cable",
      category: id.toLowerCase(),
      status: "hidden",
      stock: "low",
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
