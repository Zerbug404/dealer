import { describe, expect, it } from "vitest";
import { parseRangeDays, percentChange, rangeDates } from "./ranges";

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

describe("rangeDates", () => {
  it("lists the days of the range in the time zone, across months", () => {
    // 22 Dec 2026, 8:30 PM UTC is already 23 Dec in Colombo.
    const now = new Date("2026-12-22T20:30:00Z");
    expect(rangeDates({ days: 7, timeZone: "Asia/Colombo", now })).toEqual([
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
    ]);
    const march = rangeDates({ days: 30, timeZone: "UTC", now: new Date("2026-03-02T10:00:00Z") });
    expect(march[0]).toBe("2026-02-01");
    expect(march.at(-1)).toBe("2026-03-02");
    expect(march).toHaveLength(30);
  });
});
