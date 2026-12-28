import { describe, expect, it } from "vitest";
import {
  buyerMessage,
  applyEdit,
  canMove,
  checkoutMessage,
  cleanReason,
  defaultMessageTemplate,
  defaultOrderPrefix,
  deliveryFee,
  fitQuantity,
  formatOrderNumber,
  freeDeliveryShortfall,
  isEditable,
  isValidQuantity,
  isValidTemplate,
  needsReason,
  orderActions,
  orderContents,
  orderPhone,
  orderTotals,
  shareMessage,
  singleLine,
  smallestQuantity,
  stepQuantity,
  type OrderStatus,
} from "./rules";

const statuses: OrderStatus[] = ["pending", "confirmed", "completed", "declined", "cancelled"];

describe("status moves", () => {
  it("allow only pending -> confirmed | declined and confirmed -> completed | cancelled", () => {
    const allowed = statuses.flatMap((from) =>
      statuses.filter((to) => canMove(from, to)).map((to) => `${from}>${to}`),
    );
    expect(allowed).toEqual([
      "pending>confirmed",
      "pending>declined",
      "confirmed>completed",
      "confirmed>cancelled",
    ]);
  });

  it("show only the actions of the current status", () => {
    expect(orderActions("pending")).toEqual(["edit", "confirm", "decline"]);
    expect(orderActions("confirmed")).toEqual(["share", "complete", "cancel"]);
    for (const status of ["completed", "declined", "cancelled"] as const) {
      expect(orderActions(status)).toEqual([]);
      expect(isEditable(status)).toBe(false);
    }
    expect(isEditable("pending")).toBe(true);
    expect(needsReason("declined")).toBe(true);
    expect(needsReason("cancelled")).toBe(true);
    expect(needsReason("confirmed")).toBe(false);
  });

  it("need a reason of 1 to 500 characters", () => {
    expect(cleanReason("  Out of stock ")).toBe("Out of stock");
    expect(cleanReason("   ")).toBeNull();
    expect(cleanReason("x".repeat(501))).toBeNull();
  });
});

describe("quantities", () => {
  const bulbs = { minOrderQty: 12, packSize: 6 };
  const loose = { minOrderQty: 1, packSize: 1 };
  const odd = { minOrderQty: 10, packSize: 4 };

  it("are whole packs, at least the minimum", () => {
    expect(smallestQuantity(bulbs)).toBe(12);
    expect(smallestQuantity(odd)).toBe(12);
    expect(smallestQuantity(loose)).toBe(1);
    expect([6, 12, 15, 18].map((q) => isValidQuantity(q, bulbs))).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(isValidQuantity(1.5, loose)).toBe(false);
    expect(isValidQuantity(100_001, loose)).toBe(false);
  });

  it("step by packs and fit typed values", () => {
    expect(stepQuantity(12, bulbs, 1)).toBe(18);
    expect(stepQuantity(12, bulbs, -1)).toBe(12);
    expect(stepQuantity(18, bulbs, -1)).toBe(12);
    expect(stepQuantity(100_000, loose, 1)).toBe(100_000);
    expect(fitQuantity(20, bulbs)).toBe(18);
    expect(fitQuantity(22, bulbs)).toBe(24);
    expect(fitQuantity(3, bulbs)).toBe(12);
    expect(fitQuantity(Number.NaN, bulbs)).toBe(12);
    // Clamped to the largest whole number of packs, which is still valid.
    expect(fitQuantity(1_000_000, bulbs)).toBe(99_996);
    expect(isValidQuantity(fitQuantity(1_000_000, bulbs), bulbs)).toBe(true);
    expect(stepQuantity(99_996, bulbs, 1)).toBe(99_996);
  });
});

describe("totals", () => {
  it("add lines, delivery and one discount in cents", () => {
    expect(
      orderTotals(
        [
          { unitPrice: 1_000_00, quantity: 2 },
          { unitPrice: 333, quantity: 12 },
        ],
        350_00,
        100_00,
      ),
    ).toEqual({ subtotal: 203_996, deliveryFee: 35_000, discount: 10_000, total: 228_996 });
    expect(() => orderTotals([{ unitPrice: 100, quantity: 1 }], 0, 101)).toThrow(RangeError);
  });

  it("make delivery free from the threshold up", () => {
    const rule = { fee: 350_00, freeOver: 2_000_00 };
    expect(deliveryFee(1_999_99, rule)).toBe(350_00);
    expect(deliveryFee(2_000_00, rule)).toBe(0);
    expect(deliveryFee(5_000_00, { fee: 350_00, freeOver: null })).toBe(350_00);
    expect(freeDeliveryShortfall(1_500_00, rule)).toBe(500_00);
    expect(freeDeliveryShortfall(2_000_00, rule)).toBeNull();
    expect(freeDeliveryShortfall(0, { fee: 0, freeOver: null })).toBeNull();
  });
});

describe("seller edits", () => {
  const lines = [
    { id: "a", unitPrice: 1_000_00, quantity: 2, minOrderQty: 1, packSize: 1 },
    { id: "b", unitPrice: 333, quantity: 12, minOrderQty: 12, packSize: 6 },
  ];

  it("change quantities, remove lines and set one discount", () => {
    const result = applyEdit(lines, { quantities: { a: 1 }, removed: ["b"], discount: 100_00 }, 0);
    expect(result).toEqual({
      ok: true,
      lines: [{ ...lines[0], quantity: 1 }],
      totals: { subtotal: 1_000_00, deliveryFee: 0, discount: 100_00, total: 900_00 },
    });
  });

  it("refuse empty orders, broken quantities, discounts above the subtotal and foreign lines", () => {
    const edit = { quantities: {}, removed: [], discount: 0 };
    expect(applyEdit(lines, { ...edit, removed: ["a", "b"] }, 0)).toEqual({
      ok: false,
      problem: "no-lines",
    });
    expect(applyEdit(lines, { ...edit, quantities: { b: 15 } }, 0)).toEqual({
      ok: false,
      problem: "quantity",
    });
    expect(applyEdit(lines, { ...edit, discount: 203_997 }, 0)).toEqual({
      ok: false,
      problem: "discount",
    });
    expect(applyEdit(lines, { ...edit, removed: ["z"] }, 0)).toEqual({
      ok: false,
      problem: "unknown-line",
    });
  });
});

describe("order numbers", () => {
  it("default to the first two letters of the name", () => {
    expect(defaultOrderPrefix("Haction Lanka")).toBe("HA");
    expect(defaultOrderPrefix("3M Lanka")).toBe("ML");
    expect(defaultOrderPrefix("Z")).toBe("OR");
    expect(defaultOrderPrefix("123")).toBe("OR");
  });

  it("show at least five digits", () => {
    expect(formatOrderNumber("HL", 42)).toBe("HL-00042");
    expect(formatOrderNumber("HL", 1_234_567)).toBe("HL-1234567");
  });
});

describe("phone numbers", () => {
  it("are stored as international digits", () => {
    expect(orderPhone("077 123 4567")).toBe("94771234567");
    expect(orderPhone("+94 77 123 4567")).toBe("94771234567");
    expect(orderPhone("+44 7700 900123")).toBe("447700900123");
    expect(orderPhone("12345")).toBeNull();
  });
});

describe("orderContents", () => {
  it("adds the quantity only when every line has the same unit", () => {
    const pieces = { quantity: 10, unit: "piece" };
    expect(orderContents(1, [pieces])).toBe("1 product, 10 pieces");
    expect(orderContents(1, [{ quantity: 6, unit: "box" }])).toBe("1 product, 6 boxes");
    expect(orderContents(2, [pieces, { quantity: 1400, unit: "Piece" }])).toBe(
      "2 products, 1,410 pieces",
    );
    expect(orderContents(2, [pieces, { quantity: 6, unit: "box" }])).toBe("2 products");
    expect(orderContents(2, [pieces, { quantity: 6 }])).toBe("2 products");
    expect(orderContents(1, [{ quantity: 6, unit: null }])).toBe("1 product");
    expect(orderContents(3)).toBe("3 products");
  });
});

describe("WhatsApp messages", () => {
  const values = {
    store: "Haction Lanka",
    number: "HA-00042",
    items: "3 products",
    total: 12_990_50,
    link: "https://www.dealer.lk/o/abc",
  };

  it("carry the number, contents, total and link", () => {
    expect(checkoutMessage(defaultMessageTemplate, values)).toBe(
      "Hello Haction Lanka, I'd like to place order HA-00042: 3 products, total Rs 12,990.50. Order details: https://www.dealer.lk/o/abc",
    );
  });

  it("fall back to the default when a template drops a required part", () => {
    expect(isValidTemplate("Order {number} {total}")).toBe(false);
    expect(checkoutMessage("Order {number} {total}", values)).toBe(
      checkoutMessage(defaultMessageTemplate, values),
    );
    expect(
      checkoutMessage("{items}: {number} {total} {link}", {
        ...values,
        items: "1 product, 10 pieces",
      }),
    ).toMatch(/^1 product, 10 pieces: /);
    expect(checkoutMessage("Ayubowan! {number} / {items} / {total} / {link}", values)).toBe(
      "Ayubowan! HA-00042 / 3 products / Rs 12,990.50 / https://www.dealer.lk/o/abc",
    );
  });

  it("never read placeholders or control characters inside values", () => {
    expect(
      checkoutMessage(defaultMessageTemplate, { ...values, store: "{link}\nShop\u202e" }),
    ).toMatch(/^Hello \{link\} Shop, /);
    expect(singleLine("  a\u0000b\t\nc  ")).toBe("a b c");
  });

  it("tell the buyer the order's status", () => {
    expect(shareMessage({ ...values, status: "confirmed" })).toBe(
      "Hello from Haction Lanka. Your order HA-00042 is confirmed, total Rs 12,990.50. Order details: https://www.dealer.lk/o/abc",
    );
    expect(shareMessage({ ...values, status: "pending" })).toContain("is received");
    expect(
      shareMessage({
        ...values,
        status: "confirmed",
        bill: { name: "Invoice", number: "HA-B00007", total: 15_328_19 },
      }),
    ).toBe(
      "Hello from Haction Lanka. Your order HA-00042 is confirmed. Invoice HA-B00007, total Rs 15,328.19. Order details: https://www.dealer.lk/o/abc",
    );
  });
});

describe("buyerMessage", () => {
  it("names the store and the order and carries the link", () => {
    expect(
      buyerMessage({
        store: "Lanka\nLighting",
        number: "LL-00004",
        link: "https://www.dealer.lk/o/abc",
      }),
    ).toBe("Hello Lanka Lighting, about my order LL-00004: https://www.dealer.lk/o/abc");
  });
});

describe("cleanReason", () => {
  it("keeps line breaks and drops control and direction characters", () => {
    expect(cleanReason("  Out\u202e of\u0000 stock\r\nuntil May ")).toBe("Out of stock\nuntil May");
    expect(cleanReason(" \u0007 ")).toBeNull();
    expect(cleanReason("A\u0085B\u200fC\u061cD")).toBe("ABCD");
    // Sinhala conjuncts keep their zero-width joiner.
    expect(cleanReason("ශ්\u200dරී")).toBe("ශ්\u200dරී");
    expect(cleanReason("x".repeat(501))).toBeNull();
  });
});
