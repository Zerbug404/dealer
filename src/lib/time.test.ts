import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, greeting, isoDate } from "./time";

describe("greeting", () => {
  it("uses the hour in the business's time zone", () => {
    // 03:30 UTC is 09:00 in Colombo.
    expect(greeting(new Date("2026-12-20T03:30:00Z"), "Asia/Colombo")).toBe("Good morning");
    expect(greeting(new Date("2026-12-20T08:30:00Z"), "Asia/Colombo")).toBe("Good afternoon");
    expect(greeting(new Date("2026-12-20T13:30:00Z"), "Asia/Colombo")).toBe("Good evening");
    expect(greeting(new Date("2026-12-19T23:30:00Z"), "Asia/Colombo")).toBe("Good morning");
    expect(greeting(new Date("2026-12-19T20:00:00Z"), "Asia/Colombo")).toBe("Good evening");
  });
});

describe("formatDateTime and formatDate", () => {
  it("show the date and time in the business's time zone", () => {
    // 04:54 UTC is 10:24 in Colombo.
    const date = new Date("2026-12-20T04:54:00Z");
    expect(formatDateTime(date, "Asia/Colombo")).toBe("20 Dec 2026, 10:24 AM");
    expect(formatDateTime(new Date("2026-12-20T13:35:00Z"), "Asia/Colombo")).toBe(
      "20 Dec 2026, 7:05 PM",
    );
    expect(formatDate(new Date("2026-12-19T19:00:00Z"), "Asia/Colombo")).toBe("20 Dec 2026");
  });
});

describe("isoDate", () => {
  it("gives the calendar date in the time zone", () => {
    // 20:00 UTC on 21 Dec is 01:30 on 22 Dec in Colombo.
    const late = new Date("2026-12-21T20:00:00Z");
    expect(isoDate(late, "Asia/Colombo")).toBe("2026-12-22");
    expect(isoDate(late, "UTC")).toBe("2026-12-21");
  });
});
