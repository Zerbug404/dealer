import { describe, expect, it } from "vitest";
import { maxCents, takePercentOff } from "@/lib/money";
import {
  nextTradeRequestAt,
  formatPercentOff,
  parsePercentOff,
  priceListHue,
  resolvePrices,
  type PriceListRule,
} from "./rules";

const retail: PriceListRule = {
  id: "retail",
  label: "Retail",
  isRetail: true,
  percentOffBp: null,
  showRetailStrike: false,
};
const reseller: PriceListRule = {
  id: "reseller",
  label: "Reseller price",
  isRetail: false,
  percentOffBp: null,
  showRetailStrike: true,
};
const wholesale: PriceListRule = {
  id: "wholesale",
  label: "Wholesale price",
  isRetail: false,
  percentOffBp: 2_000,
  showRetailStrike: false,
};
const variants = [
  { id: "lamp", retailPrice: 1_299_000 },
  { id: "bulb", retailPrice: 12_995 },
  { id: "free", retailPrice: 0 },
];
const none = new Map<string, number>();

describe("resolvePrices", () => {
  it("gives Retail to guests and buyers without a list, with no label", () => {
    for (const list of [null, retail]) {
      const prices = resolvePrices(list, variants, new Map([["lamp", 1]]));
      expect(prices.get("lamp")).toEqual({
        variantId: "lamp",
        price: 1_299_000,
        retailPrice: 1_299_000,
        source: "retail",
        label: null,
        strikeRetail: false,
      });
    }
  });

  it("uses an entered price first, and falls back to Retail without a rule", () => {
    const prices = resolvePrices(reseller, variants, new Map([["lamp", 1_100_000]]));
    expect(prices.get("lamp")).toMatchObject({
      price: 1_100_000,
      source: "entered",
      label: "Reseller price",
      strikeRetail: true,
    });
    expect(prices.get("bulb")).toMatchObject({
      price: 12_995,
      source: "retail",
      label: "Reseller price",
      strikeRetail: false,
    });
  });

  it("takes the list's percentage off Retail, rounding half up once per variant", () => {
    const prices = resolvePrices(wholesale, variants, none);
    expect(prices.get("lamp")).toMatchObject({ price: 1_039_200, source: "percent" });
    // 12,995 * 0.8 = 10,396 exactly; 12,995 * 0.875 = 11,370.625 -> 11,371.
    expect(prices.get("bulb")!.price).toBe(10_396);
    expect(
      resolvePrices({ ...wholesale, percentOffBp: 1_250 }, variants, none).get("bulb")!.price,
    ).toBe(11_371);
    expect(prices.get("free")).toMatchObject({ price: 0, source: "percent" });
  });

  it("lets an entered price beat the percentage, even a zero or a higher one", () => {
    const prices = resolvePrices(
      wholesale,
      variants,
      new Map([
        ["lamp", 0],
        ["bulb", 20_000],
      ]),
    );
    expect(prices.get("lamp")).toMatchObject({ price: 0, source: "entered" });
    expect(prices.get("bulb")).toMatchObject({ price: 20_000, source: "entered" });
  });

  it("crosses out Retail only when the list says so and the price is lower", () => {
    const prices = resolvePrices(
      reseller,
      variants,
      new Map([
        ["lamp", 1_299_000],
        ["bulb", 20_000],
        ["free", 0],
      ]),
    );
    expect([...prices.values()].map((price) => price.strikeRetail)).toEqual([false, false, false]);
    expect(
      resolvePrices({ ...wholesale, showRetailStrike: true }, variants, none).get("lamp")!
        .strikeRetail,
    ).toBe(true);
  });

  it("handles the largest price without losing a cent", () => {
    const prices = resolvePrices(
      { ...wholesale, percentOffBp: 1 },
      [{ id: "max", retailPrice: maxCents }],
      none,
    );
    expect(prices.get("max")!.price).toBe(99_990_000_000);
    expect(takePercentOff(maxCents, 9_999)).toBe(10_000_000);
    expect(() => takePercentOff(100, 0)).toThrow(RangeError);
    expect(() => takePercentOff(100, 10_000)).toThrow(RangeError);
    expect(() => takePercentOff(-1, 100)).toThrow(RangeError);
  });
});

describe("percentages", () => {
  it("reads 0.01 to 99.99 with up to 2 decimals into basis points", () => {
    expect(parsePercentOff("20")).toBe(2_000);
    expect(parsePercentOff(" 12.5 % ")).toBe(1_250);
    expect(parsePercentOff("0.01")).toBe(1);
    expect(parsePercentOff("99.99")).toBe(9_999);
    for (const bad of ["0", "0.00", "100", "12.345", "-5", "abc", "", "1e1", "5,5"]) {
      expect(parsePercentOff(bad), bad).toBeNull();
    }
  });

  it("shows basis points without needless zeros", () => {
    expect(formatPercentOff(2_000)).toBe("20 %");
    expect(formatPercentOff(1_250)).toBe("12.5 %");
    expect(formatPercentOff(5)).toBe("0.05 %");
    expect(formatPercentOff(9_999)).toBe("99.99 %");
  });
});

describe("priceListHue", () => {
  it("takes the six hues in order and starts again after them", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(priceListHue)).toEqual([
      "green",
      "blue",
      "violet",
      "amber",
      "teal",
      "rose",
      "green",
    ]);
  });
});

describe("nextTradeRequestAt", () => {
  const decided = new Date("2026-12-01T10:00:00Z");
  it("waits 7 days from the decision", () => {
    expect(nextTradeRequestAt(decided, new Date("2026-12-08T09:59:59Z"))).toEqual(
      new Date("2026-12-08T10:00:00Z"),
    );
  });
  it("allows a new request once 7 days have passed", () => {
    expect(nextTradeRequestAt(decided, new Date("2026-12-08T10:00:00Z"))).toBeNull();
  });
});
