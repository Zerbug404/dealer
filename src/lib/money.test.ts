import { describe, expect, it } from "vitest";
import {
  changeByPercent,
  changePriceByPercent,
  formatBillMoney,
  formatMoney,
  maxCents,
  moneyForExport,
  parseMoney,
  PriceTooHighError,
} from "./money";

describe("parseMoney", () => {
  it("reads common ways of writing a price", () => {
    expect(parseMoney("1250")).toBe(125_000);
    expect(parseMoney("1,250.50")).toBe(125_050);
    expect(parseMoney("Rs 1,250.5")).toBe(125_050);
    expect(parseMoney("Rs. 99")).toBe(9_900);
    expect(parseMoney("LKR 12,990.00")).toBe(1_299_000);
    expect(parseMoney(" 0 ")).toBe(0);
    expect(parseMoney(12.5)).toBe(1_250);
  });

  it("refuses negative, oversized and malformed amounts", () => {
    for (const bad of ["", "-5", "12.345", "abc", "1.2.3", "Rs", "1e5", "10000000000.01"]) {
      expect(parseMoney(bad), bad).toBeNull();
    }
    expect(parseMoney("1000000000")).toBe(maxCents);
  });
});

describe("changeByPercent", () => {
  it("rounds half up to the cent once", () => {
    expect(changeByPercent(1_000, 10)).toBe(1_100);
    expect(changeByPercent(999, 5)).toBe(1_049); // 1048.95 -> 1049
    expect(changeByPercent(1_005, -50)).toBe(503); // 502.5 -> 503
    expect(changeByPercent(12_345, 12.5)).toBe(13_888); // 13888.125 -> 13888
  });

  it("never goes below zero or above the maximum", () => {
    expect(changeByPercent(1_000, -150)).toBe(0);
    expect(changeByPercent(maxCents, 50)).toBe(maxCents);
  });
});

describe("formatting", () => {
  it("shows rupees on screen and plain numbers for spreadsheets", () => {
    expect(formatMoney(1_299_000)).toBe("Rs 12,990");
    expect(formatMoney(1_299_050)).toBe("Rs 12,990.50");
    expect(formatBillMoney(1_299_000)).toBe("LKR 12,990.00");
    expect(formatBillMoney(1_299_005, "USD")).toBe("USD 12,990.05");
    expect(formatBillMoney(0)).toBe("LKR 0.00");
    expect(moneyForExport(1_299_000)).toBe("12990");
    expect(moneyForExport(1_299_050)).toBe("12990.5");
    expect(moneyForExport(1_299_005)).toBe("12990.05");
    expect(parseMoney(moneyForExport(1_299_005))).toBe(1_299_005);
  });
});

describe("invalid amounts", () => {
  it("refuses amounts that are not whole, positive cents", () => {
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, maxCents + 1]) {
      expect(() => formatMoney(bad)).toThrow(RangeError);
      expect(() => moneyForExport(bad)).toThrow(RangeError);
      expect(() => changeByPercent(bad, 10)).toThrow(RangeError);
    }
  });

  it("refuses a percentage that is not a finite number", () => {
    expect(() => changeByPercent(1000, Number.NaN)).toThrow(RangeError);
    expect(() => changeByPercent(1000, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("changePriceByPercent", () => {
  it("never takes a priced item down to free", () => {
    expect(changePriceByPercent(1, -99.99)).toBe(1);
    expect(changePriceByPercent(0, -50)).toBe(0);
    expect(changePriceByPercent(10_000, -12.5)).toBe(8_750);
  });

  it("refuses a raise past the largest amount", () => {
    expect(() => changePriceByPercent(maxCents - 1, 10)).toThrow(PriceTooHighError);
    expect(changePriceByPercent(maxCents, 10)).toBe(maxCents);
  });
});
