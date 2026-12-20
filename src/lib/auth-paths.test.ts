import { describe, expect, it } from "vitest";
import { safeNextPath, signInPath } from "./auth-paths";

describe("safeNextPath", () => {
  it.each([
    ["/w", "/w"],
    ["/w/acme/orders?status=pending", "/w/acme/orders?status=pending"],
    ["/o/abc#items", "/o/abc#items"],
  ])("keeps same-site path %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    [null],
    [""],
    ["https://evil.example/w"],
    ["//evil.example/w"],
    ["/\\evil.example"],
    ["\\\\evil.example"],
    ["javascript:alert(1)"],
    ["w/relative"],
    ["/w\n/x"],
    ["/.//evil.example"],
    ["/%2e//evil.example"],
    ["/./\\evil.example"],
    ["/..//evil.example"],
  ])("falls back to /w for %j", (input) => {
    expect(safeNextPath(input)).toBe("/w");
  });
});

describe("signInPath", () => {
  it("encodes the return path", () => {
    expect(signInPath("/w?x=1&y=2")).toBe("/sign-in?next=%2Fw%3Fx%3D1%26y%3D2");
  });
});
