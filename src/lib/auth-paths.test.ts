import { describe, expect, it } from "vitest";
import { isWorkspacePath, safeNextPath, signInPath, storeReturnPath } from "./auth-paths";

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

describe("isWorkspacePath", () => {
  it("matches the workspace and paths under it", () => {
    expect(isWorkspacePath("/w")).toBe(true);
    expect(isWorkspacePath("/w/")).toBe(true);
    expect(isWorkspacePath("/w/acme/orders")).toBe(true);
  });

  it("does not match other paths that start with w", () => {
    expect(isWorkspacePath("/wholesale")).toBe(false);
    expect(isWorkspacePath("/website")).toBe(false);
    expect(isWorkspacePath("/")).toBe(false);
    expect(isWorkspacePath("/s/w")).toBe(false);
  });
});

describe("storeReturnPath", () => {
  it("keeps store paths only", () => {
    expect(storeReturnPath("/s/haction/trade")).toBe("/s/haction/trade");
    expect(storeReturnPath("/haction/trade?x=1")).toBe("/haction/trade?x=1");
    expect(storeReturnPath("/w/haction")).toBeNull();
    expect(storeReturnPath("/sign-in")).toBeNull();
    expect(storeReturnPath("/")).toBeNull();
    expect(storeReturnPath("//evil.example/s/x")).toBeNull();
    expect(storeReturnPath("https://evil.example/s/x")).toBeNull();
    expect(storeReturnPath("")).toBeNull();
    expect(storeReturnPath(null)).toBeNull();
  });
});
