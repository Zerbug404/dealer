import { describe, expect, it } from "vitest";
import { addLine, cartItemCount, cartKey, maxCartLines, parseCart, setLine } from "./cart-store";

const a = "0b0e4f5e-6f0a-4c3e-9a51-1d2a3b4c5d6e";
const b = "1c1f5a6f-7a1b-4d4f-8b62-2e3b4c5d6e7f";

describe("parseCart", () => {
  it("keeps valid lines and drops everything else", () => {
    const raw = JSON.stringify([
      { variantId: a.toUpperCase(), quantity: 2 },
      { variantId: a, quantity: 5 },
      { variantId: "not-an-id", quantity: 1 },
      { variantId: b, quantity: 0 },
      { variantId: b, quantity: 1.5 },
      { variantId: b, quantity: "3" },
      null,
      { variantId: b, quantity: 3, price: 1 },
    ]);
    expect(parseCart(raw)).toEqual([
      { variantId: a, quantity: 2 },
      { variantId: b, quantity: 3 },
    ]);
  });

  it("survives broken storage and caps quantities and lines", () => {
    expect(parseCart(null)).toEqual([]);
    expect(parseCart("{oops")).toEqual([]);
    expect(parseCart('{"variantId":1}')).toEqual([]);
    expect(parseCart(JSON.stringify([{ variantId: a, quantity: 10_000_000 }]))).toEqual([
      { variantId: a, quantity: 100_000 },
    ]);
    const many = Array.from({ length: maxCartLines + 5 }, (_, i) => ({
      variantId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      quantity: 1,
    }));
    expect(parseCart(JSON.stringify(many))).toHaveLength(maxCartLines);
  });
});

describe("cart changes", () => {
  it("adds to a line or appends one, sets and removes lines, and counts items", () => {
    let lines = addLine([], { variantId: a, quantity: 2 });
    lines = addLine(lines, { variantId: a.toUpperCase(), quantity: 3 });
    lines = addLine(lines, { variantId: b, quantity: 1 });
    expect(lines).toEqual([
      { variantId: a, quantity: 5 },
      { variantId: b, quantity: 1 },
    ]);
    expect(cartItemCount(lines)).toBe(2);
    expect(setLine(lines, b, 4)).toEqual([
      { variantId: a, quantity: 5 },
      { variantId: b, quantity: 4 },
    ]);
    expect(setLine(lines, a, 0)).toEqual([{ variantId: b, quantity: 1 }]);
    expect(cartKey("s1")).toBe("dealer:cart:s1");
  });
});
