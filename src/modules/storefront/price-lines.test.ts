import { describe, expect, it } from "vitest";
import {
  orderSizeLines as sizeLines,
  perUnit,
  quantityLabel,
  quantityTotal,
  smallestOrderLine,
} from "./price-lines";

/** The lines as they read on the page. */
const orderSizeLines = (...args: Parameters<typeof sizeLines>) =>
  sizeLines(...args).map(({ label, amount }) => `${label}: ${amount}`);

const piece = { unit: "piece", minOrderQty: 10, packSize: 1 };
const packs = { unit: "piece", minOrderQty: 24, packSize: 12 };
const boxes = { unit: "box", minOrderQty: 6, packSize: 6 };

// The three examples of the approved plan, word for word.
describe("the agreed wording", () => {
  it("per piece, minimum 10", () => {
    expect(perUnit(piece.unit)).toBe("/ piece");
    expect(orderSizeLines(piece, 1_030_000)).toEqual(["Min 10 pieces: Rs 103,000"]);
    expect(quantityTotal(piece, 10, 1_030_000)).toBe("Total for 10 pieces: Rs 103,000");
    expect(quantityLabel(piece, 10)).toBe("10 pieces");
  });

  it("per piece, packs of 12, minimum 24", () => {
    expect(orderSizeLines(packs, 39_000)).toEqual([
      "Pack of 12: Rs 4,680",
      "Min 24 pieces: Rs 9,360",
    ]);
    expect(quantityTotal(packs, 24, 39_000)).toBe("24 pieces (2 packs): Rs 9,360");
    expect(quantityLabel(packs, 24)).toBe("24 pieces (2 packs)");
  });

  it("sold by the box, in 6s", () => {
    expect(perUnit(boxes.unit)).toBe("/ box");
    expect(orderSizeLines(boxes, 200_000)).toEqual(["Sold in 6s: Rs 12,000"]);
    expect(quantityTotal(boxes, 6, 200_000)).toBe("6 boxes: Rs 12,000");
    expect(quantityLabel(boxes, 6)).toBe("6 boxes");
  });
});

it("says nothing more when one unit can be bought", () => {
  expect(orderSizeLines({ unit: "piece", minOrderQty: 1, packSize: 1 }, 5_000)).toEqual([]);
});

it("shows a minimum that can really be bought", () => {
  // A minimum of 10 with packs of 12 sells 12, so the pack line is enough.
  expect(orderSizeLines({ unit: "piece", minOrderQty: 10, packSize: 12 }, 100)).toEqual([
    "Pack of 12: Rs 12",
  ]);
  expect(orderSizeLines({ unit: "piece", minOrderQty: 13, packSize: 12 }, 100)).toEqual([
    "Pack of 12: Rs 12",
    "Min 24 pieces: Rs 24",
  ]);
});

it("starts the totals with from when sizes have different prices", () => {
  expect(orderSizeLines(packs, 39_000, true)).toEqual([
    "Pack of 12: from Rs 4,680",
    "Min 24 pieces: from Rs 9,360",
  ]);
});

it("tells the seller what the smallest order costs", () => {
  expect(smallestOrderLine(packs, 39_000)).toBe("Smallest order 24 pieces: Rs 9,360");
  expect(smallestOrderLine({ unit: "piece", minOrderQty: 10, packSize: 12 }, 39_000)).toBe(
    "Smallest order 12 pieces: Rs 4,680",
  );
  expect(smallestOrderLine({ unit: "piece", minOrderQty: 1, packSize: 1 }, 39_000)).toBeNull();
});
