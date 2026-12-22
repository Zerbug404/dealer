import { expect, it } from "vitest";
import { adminCodeHours, hasRecentCode } from "./two-step-age";

const now = Date.UTC(2026, 11, 22, 12);
const ago = (hours: number) => now / 1000 - hours * 3600;
const code = (hours: number) => ({ method: "totp", timestamp: ago(hours) });

it("accepts a code from the last 12 hours, and the newest when there are several", () => {
  expect(hasRecentCode([code(0)], now)).toBe(true);
  expect(hasRecentCode([code(adminCodeHours - 0.01)], now)).toBe(true);
  expect(hasRecentCode([code(30), code(1)], now)).toBe(true);
});

it("refuses an older code, a session without one, and a claim it cannot read", () => {
  expect(hasRecentCode([code(adminCodeHours)], now)).toBe(false);
  expect(hasRecentCode([{ method: "oauth", timestamp: ago(0) }, code(13)], now)).toBe(false);
  for (const amr of [undefined, null, [], ["totp"], [{ method: "totp" }], "totp", {}]) {
    expect(hasRecentCode(amr, now)).toBe(false);
  }
});
