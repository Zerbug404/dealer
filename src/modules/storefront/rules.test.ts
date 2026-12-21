import { describe, expect, it } from "vitest";
import {
  isBotUserAgent,
  parseStoreBeacon,
  readStoreSession,
  chooseOption,
  findVariant,
  isFiltered,
  isOptionAvailable,
  minimumOrderLabel,
  optionValues,
  packSizeLabel,
  stockStatus,
  whatsappShareLink,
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

describe("stockStatus", () => {
  it("is null when stock is not tracked", () => {
    expect(stockStatus({ stockQty: null, lowStockLevel: 5 })).toBeNull();
  });
  it("is out, low or in stock", () => {
    expect(stockStatus({ stockQty: 0, lowStockLevel: null })).toBe("out_of_stock");
    expect(stockStatus({ stockQty: 5, lowStockLevel: 5 })).toBe("low_stock");
    expect(stockStatus({ stockQty: 6, lowStockLevel: 5 })).toBe("in_stock");
    expect(stockStatus({ stockQty: 1, lowStockLevel: null })).toBe("in_stock");
  });
});

describe("variant picking", () => {
  const names = ["Size", "Colour"];
  const variants = [
    { id: "s-black", options: { Size: "S", Colour: "Black" } },
    { id: "m-black", options: { Size: "M", Colour: "Black" } },
    { id: "m-white", options: { Size: "M", Colour: "White" } },
  ];

  it("lists each option's values in order of appearance", () => {
    expect(optionValues(names, variants)).toEqual([
      ["S", "M"],
      ["Black", "White"],
    ]);
  });

  it("finds the variant for a full selection only", () => {
    expect(findVariant(names, variants, { Size: "M", Colour: "White" })?.id).toBe("m-white");
    expect(findVariant(names, variants, { Size: "S", Colour: "White" })).toBeNull();
    expect(findVariant([], [{ id: "one", options: {} }], {})?.id).toBe("one");
  });

  it("disables values that lead to no variant", () => {
    const small = { Size: "S", Colour: "Black" };
    expect(isOptionAvailable(names, variants, small, "Colour", "White")).toBe(false);
    expect(isOptionAvailable(names, variants, small, "Size", "M")).toBe(true);
    expect(isOptionAvailable(names, variants, small, "Colour", "Black")).toBe(true);
  });

  it("moves other choices to a real variant when needed", () => {
    expect(
      chooseOption(names, variants, { Size: "M", Colour: "Black" }, "Colour", "White"),
    ).toEqual({
      Size: "M",
      Colour: "White",
    });
    expect(
      chooseOption(names, variants, { Size: "S", Colour: "Black" }, "Colour", "White"),
    ).toEqual({
      Size: "M",
      Colour: "White",
    });
  });
});

describe("order labels", () => {
  it("shows a minimum order only above one, with the unit", () => {
    expect(minimumOrderLabel(1, "piece")).toBeNull();
    expect(minimumOrderLabel(10, "piece")).toBe("Minimum order 10 pieces");
    expect(minimumOrderLabel(1200, "box")).toBe("Minimum order 1,200 boxes");
    expect(minimumOrderLabel(5, "kg")).toBe("Minimum order 5 kg");
    expect(minimumOrderLabel(3, "")).toBe("Minimum order 3 pieces");
  });
  it("shows a pack size only above one", () => {
    expect(packSizeLabel(1)).toBeNull();
    expect(packSizeLabel(12)).toBe("Pack of 12");
  });
});

describe("whatsappShareLink", () => {
  it("shares the name and link with no number", () => {
    expect(whatsappShareLink("Cable & charger", "https://dealer.lk/s/a/products/1")).toBe(
      "https://wa.me/?text=Cable%20%26%20charger%0Ahttps%3A%2F%2Fdealer.lk%2Fs%2Fa%2Fproducts%2F1",
    );
  });
});

describe("analytics rules", () => {
  const phone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  it("tells people from bots and previews", () => {
    expect(isBotUserAgent(phone)).toBe(false);
    for (const agent of [
      null,
      "",
      "Googlebot/2.1 (+http://www.google.com/bot.html)",
      "WhatsApp/2.23.20.0 A",
      "facebookexternalhit/1.1",
      "curl/8.5.0",
      "Mozilla/5.0 HeadlessChrome/120.0",
    ]) {
      expect(isBotUserAgent(agent)).toBe(true);
    }
  });
  it("reads beacon bodies strictly", () => {
    const id = "6f1c2b9e-1d2a-4c3b-8a7d-0e1f2a3b4c5d";
    expect(parseStoreBeacon({})).toEqual({ event: "page", productId: null });
    expect(parseStoreBeacon({ productId: id.toUpperCase() })).toEqual({
      event: "page",
      productId: id,
    });
    expect(parseStoreBeacon({ event: "add_to_cart", productId: id })).toEqual({
      event: "add_to_cart",
      productId: id,
    });
    expect(parseStoreBeacon({ event: "add_to_cart" })).toBeNull();
    expect(parseStoreBeacon({ event: "checkout_started" })).toEqual({
      event: "checkout_started",
      productId: null,
    });
    expect(parseStoreBeacon({ event: "checkout_started", productId: id })).toBeNull();
    expect(parseStoreBeacon({ event: "order_submitted", productId: id })).toBeNull();
    expect(parseStoreBeacon({ productId: "x" })).toBeNull();
    expect(parseStoreBeacon([])).toBeNull();
    expect(parseStoreBeacon("x")).toBeNull();
    expect(readStoreSession(id)).toBe(id);
    expect(readStoreSession("nope")).toBeNull();
    expect(readStoreSession(undefined)).toBeNull();
  });
});
