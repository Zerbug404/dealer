import { describe, expect, it } from "vitest";
import { typeAndCity } from "./business-types";

describe("typeAndCity", () => {
  it("joins what says something, and leaves out the rest", () => {
    expect(typeAndCity("wholesaler", "Kandy")).toBe("Wholesaler · Kandy");
    expect(typeAndCity("other", "Kandy")).toBe("Kandy");
    expect(typeAndCity("wholesaler", "")).toBe("Wholesaler");
    expect(typeAndCity("unknown", "")).toBe("");
  });
});
