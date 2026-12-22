import { describe, expect, it } from "vitest";
import { parseRangeDays, percentChange } from "./ranges";

describe("parseRangeDays", () => {
  it("accepts 7, 30 and 90 only", () => {
    expect(parseRangeDays("7")).toBe(7);
    expect(parseRangeDays(["90", "7"])).toBe(90);
    expect(parseRangeDays("14")).toBe(30);
    expect(parseRangeDays(undefined)).toBe(30);
    expect(parseRangeDays("7.0")).toBe(30);
  });
});

describe("percentChange", () => {
  it("rounds half away from zero and hides changes with no previous data", () => {
    expect(percentChange({ current: 150, previous: 100 })).toBe(50);
    expect(percentChange({ current: 1, previous: 8 })).toBe(-88);
    expect(percentChange({ current: 3, previous: 8 })).toBe(-63);
    expect(percentChange({ current: 0, previous: 4 })).toBe(-100);
    expect(percentChange({ current: 7, previous: 0 })).toBeNull();
  });
});
