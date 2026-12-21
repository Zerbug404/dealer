import { describe, expect, it } from "vitest";
import {
  isFiltered,
  parseStoreProductQuery,
  productCountLabel,
  storeGreeting,
  storeProductSearch,
  whatsappChatLink,
} from "./rules";

describe("whatsappChatLink", () => {
  it("links to the number's digits with the message encoded", () => {
    expect(whatsappChatLink("+94771234567", "Hello A & B?")).toBe(
      "https://wa.me/94771234567?text=Hello%20A%20%26%20B%3F",
    );
  });

  it("returns null when there is no usable number", () => {
    expect(whatsappChatLink("", "Hi")).toBeNull();
    expect(whatsappChatLink("+1234", "Hi")).toBeNull();
    expect(whatsappChatLink("+1234567890123456", "Hi")).toBeNull();
  });
});

describe("storeGreeting", () => {
  it("names the store", () => {
    expect(storeGreeting("Unitech")).toBe("Hello Unitech, I found your store on DEALER.");
  });
});

describe("productCountLabel", () => {
  it("groups thousands and uses the singular for one", () => {
    expect(productCountLabel(0)).toBe("0 products");
    expect(productCountLabel(1)).toBe("1 product");
    expect(productCountLabel(1580)).toBe("1,580 products");
  });
});

describe("parseStoreProductQuery", () => {
  it("reads a full query and writes it back", () => {
    const query = parseStoreProductQuery({
      q: " cable ",
      category: "Cables",
      brand: "Anker",
      min: "100",
      max: "2500",
      stock: "in",
      sort: "price_asc",
      page: "3",
    });
    expect(query).toEqual({
      search: "cable",
      category: "cables",
      brand: "Anker",
      minPrice: 10_000,
      maxPrice: 250_000,
      inStock: true,
      sort: "price_asc",
      page: 3,
    });
    expect(storeProductSearch(query)).toBe(
      "?q=cable&category=cables&brand=Anker&min=100&max=2500&stock=in&sort=price_asc&page=3",
    );
  });

  it("falls back to defaults for anything invalid", () => {
    const query = parseStoreProductQuery({
      category: "../x",
      min: "-5",
      max: "1.5",
      stock: "yes",
      sort: "random",
      page: "0",
      q: "x".repeat(200),
    });
    expect(query).toMatchObject({
      category: null,
      minPrice: null,
      maxPrice: null,
      inStock: false,
      sort: "featured",
      page: 1,
    });
    expect(query.search).toHaveLength(100);
    expect(isFiltered(parseStoreProductQuery({}))).toBe(false);
    expect(storeProductSearch(parseStoreProductQuery({}))).toBe("");
  });

  it("drops control characters, which Postgres refuses in text", () => {
    expect(parseStoreProductQuery({ q: "a\u0000b", brand: "\u0000" })).toMatchObject({
      search: "ab",
      brand: null,
    });
  });

  it("swaps a price range given the wrong way round", () => {
    expect(parseStoreProductQuery({ min: "500", max: "100" })).toMatchObject({
      minPrice: 10_000,
      maxPrice: 50_000,
    });
  });
});
