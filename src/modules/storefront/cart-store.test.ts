import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addLine,
  addOutcome,
  cartItemCount,
  cartKey,
  knownTotal,
  maxCartLines,
  parseCart,
  pricesDiffer,
  quantityChanges,
  setLine,
  writeStoredCart,
} from "./cart-store";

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

describe("telling the buyer what happened", () => {
  const full = Array.from({ length: maxCartLines }, (_, i) => ({
    variantId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    quantity: 1,
  }));

  it("says a full cart takes no new item, but more of one it has", () => {
    expect(addOutcome(full, { variantId: a, quantity: 1 })).toBe("full");
    expect(addOutcome(full.slice(1), { variantId: a, quantity: 1 })).toBe("added");
    expect(addOutcome(full, { variantId: full[0]!.variantId, quantity: 1 })).toBe("added");
  });

  it("says when an item is already at the most one line holds", () => {
    const most = [{ variantId: a, quantity: 100_000 }];
    expect(addOutcome(most, { variantId: a.toUpperCase(), quantity: 1 })).toBe("limit");
  });

  it("lists quantities the store changed, with the variant, and nothing else", () => {
    const priced = [
      { variantId: a, productName: "Polo shirt", variantLabel: "Size: M", quantity: 12 },
      { variantId: b, productName: "Lamp", variantLabel: "", quantity: 1 },
    ];
    const asked = [
      { variantId: a, quantity: 10 },
      { variantId: b, quantity: 1 },
    ];
    expect(quantityChanges(asked, priced)).toEqual([
      { variantId: a, name: "Polo shirt, Size: M", from: 10, to: 12 },
    ]);
  });

  it("tells whether an item kept its price when the buyer changed", () => {
    const at = (variantId: string, unitPrice: number) => ({ variantId, unitPrice });
    expect(pricesDiffer([at(a, 100), at(b, 50)], [at(b, 50), at(a, 100)])).toBe(false);
    expect(pricesDiffer([at(a, 100)], [at(a, 80)])).toBe(true);
    // An item only one of the carts has says nothing about prices.
    expect(pricesDiffer([at(a, 100)], [at(b, 50)])).toBe(false);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("reports whether the browser saved the cart", () => {
    const setItem = vi.fn();
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { localStorage: { setItem }, dispatchEvent });
    expect(writeStoredCart("s1", [{ variantId: a, quantity: 1 }])).toBe(true);
    setItem.mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(writeStoredCart("s1", [{ variantId: a, quantity: 1 }])).toBe(false);
  });
});

describe("knownTotal", () => {
  const lines = [
    { variantId: a, quantity: 24 },
    { variantId: b, quantity: 2 },
  ];
  it("adds up every line, or gives nothing while a price is missing", () => {
    expect(
      knownTotal(
        lines,
        new Map([
          [a, 39_000],
          [b, 150_050],
        ]),
      ),
    ).toBe(1_236_100);
    expect(knownTotal(lines, new Map([[a, 39_000]]))).toBeNull();
    expect(knownTotal([{ variantId: a, quantity: 100_000 }], new Map([[a, 1e14]]))).toBeNull();
  });
});
