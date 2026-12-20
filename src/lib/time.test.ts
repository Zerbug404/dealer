import { describe, expect, it } from "vitest";
import { greeting } from "./time";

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
