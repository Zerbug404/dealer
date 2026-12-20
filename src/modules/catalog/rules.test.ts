import { describe, expect, it } from "vitest";
import {
  generateSku,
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
