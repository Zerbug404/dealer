import { describe, expect, it } from "vitest";
import {
  countUnits,
  isContainer,
  pluralUnit,
  savedQuantity,
  suggestedUnit,
  unitName,
} from "./units";

describe("unit words", () => {
  it.each([
    [1, "piece", "1 piece"],
    [10, "piece", "10 pieces"],
    [6, "box", "6 boxes"],
    [6, "Box ", "6 boxes"],
    [2, "500 g pack", "2 500 g packs"],
    [12, "kg", "12 kg"],
    [3, "dozen", "3 dozen"],
    [10, "pcs", "10 pcs"],
    [2, "bunch", "2 bunches"],
    [1200, "metre", "1,200 metres"],
    [2, "", "2 pieces"],
  ])("counts %d of %s as %s", (count, unit, words) => {
    expect(countUnits(count, unit)).toBe(words);
  });

  it("keeps a seller's own word as typed", () => {
    expect(unitName("Gift  Hamper")).toBe("Gift Hamper");
    expect(pluralUnit("Gift Hamper", 2)).toBe("Gift Hampers");
    expect(unitName("CARTON")).toBe("carton");
  });

  it("knows units that are already a pack", () => {
    for (const unit of ["pack", "Boxes", "case", "Carton", "cartons", "500 g pack", "dozen"]) {
      expect(isContainer(unit), unit).toBe(true);
    }
    for (const unit of ["piece", "kg", "set", "backpack", "glass", ""]) {
      expect(isContainer(unit), unit).toBe(false);
    }
  });

  it("offers piece for its short forms only", () => {
    expect(["pc", "PCS", "Nos.", " pcs "].map(suggestedUnit)).toEqual(Array(4).fill("piece"));
    expect(["piece", "box", "dozen", ""].map(suggestedUnit)).toEqual(Array(4).fill(null));
  });

  it("shows only the number of a quantity saved without a unit", () => {
    expect(savedQuantity(1200, null)).toBe("1,200");
    expect(savedQuantity(1200, "piece")).toBe("1,200 pieces");
  });
});
