import { describe, expect, it } from "vitest";
import {
  balanceOf,
  billTotals,
  formatBillNumber,
  paymentProblem,
  paymentStatus,
  vatOn,
} from "./rules";

describe("vatOn", () => {
  it("adds VAT rounded half up to the cent, once", () => {
    expect(vatOn(10_000_00, 1_800)).toBe(1_800_00);
    // 253,996 × 18 % = 45,719.28 cents.
    expect(vatOn(253_996, 1_800)).toBe(45_719);
    // 25 × 18 % = 4.5 cents: half rounds up.
    expect(vatOn(25, 1_800)).toBe(5);
    expect(vatOn(24, 1_800)).toBe(4);
    expect(vatOn(0, 1_800)).toBe(0);
    expect(vatOn(12_345, 0)).toBe(0);
    expect(vatOn(12_345, 10_000)).toBe(12_345);
  });

  it("refuses amounts and rates that are not whole and in range", () => {
    expect(() => vatOn(-1, 1_800)).toThrow(RangeError);
    expect(() => vatOn(1.5, 1_800)).toThrow(RangeError);
    expect(() => vatOn(100, 10_001)).toThrow(RangeError);
    expect(() => vatOn(100, 18.5)).toThrow(RangeError);
  });
});

describe("billTotals", () => {
  it("takes the discount, adds delivery, then VAT on top", () => {
    expect(
      billTotals({ subtotal: 203_996, discount: 0, deliveryFee: 50_000, vatRateBp: 1_800 }),
    ).toEqual({ taxable: 253_996, vat: 45_719, total: 299_715 });
    expect(
      billTotals({ subtotal: 203_996, discount: 10_000, deliveryFee: 50_000, vatRateBp: 0 }),
    ).toEqual({ taxable: 243_996, vat: 0, total: 243_996 });
  });

  it("refuses a discount above the subtotal", () => {
    expect(() =>
      billTotals({ subtotal: 100, discount: 101, deliveryFee: 0, vatRateBp: 0 }),
    ).toThrow(RangeError);
  });
});

describe("bill numbers and payments", () => {
  it("formats bill numbers with the prefix, B and at least 5 digits", () => {
    expect(formatBillNumber("HL", 7)).toBe("HL-B00007");
    expect(formatBillNumber("ABCDEF", 1_234_567)).toBe("ABCDEF-B1234567");
  });

  it("gives the status and balance from the paid total", () => {
    expect(paymentStatus(0, 100)).toBe("unpaid");
    expect(paymentStatus(40, 100)).toBe("part_paid");
    expect(paymentStatus(100, 100)).toBe("paid");
    // A bill for nothing owes nothing.
    expect(paymentStatus(0, 0)).toBe("paid");
    expect(balanceOf(40, 100)).toBe(60);
    expect(balanceOf(100, 100)).toBe(0);
  });

  it("checks a payment against the balance", () => {
    expect(paymentProblem(60, 60)).toBeNull();
    expect(paymentProblem(61, 60)).toBe("Enter no more than the balance.");
    expect(paymentProblem(0, 60)).toBe("Enter an amount more than zero.");
    expect(paymentProblem(1.5, 60)).toBe("Enter an amount more than zero.");
    expect(paymentProblem(1, 0)).toBe("This bill is paid.");
  });
});
