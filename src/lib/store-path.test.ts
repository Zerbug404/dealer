import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isReservedSlug, reservedSlugs } from "./reserved-slugs";
import { publicStorePath, storePath, storeProductId, storeRoute } from "./store-path";

describe("storePath", () => {
  it("builds the public address", () => {
    expect(storePath("acme")).toBe("/acme");
    expect(storePath("Acme", "/products?sort=newest")).toBe("/acme/products?sort=newest");
  });
});

describe("publicStorePath", () => {
  it("gives the same path for the internal and the public address", () => {
    expect(publicStorePath("/s/acme/products")).toBe("/acme/products");
    expect(publicStorePath("/acme/products")).toBe("/acme/products");
    expect(publicStorePath("/s-shop/s/x")).toBe("/s-shop/s/x");
  });
});

describe("storeProductId", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("finds the product at the public and the internal address, and nowhere else", () => {
    expect(storeProductId(`/acme/products/${id}`)).toBe(id);
    expect(storeProductId(`/s/acme/products/${id}`)).toBe(id);
    expect(storeProductId("/acme/products")).toBeUndefined();
    expect(storeProductId(`/acme/cart/${id}`)).toBeUndefined();
  });
});

describe("storeRoute", () => {
  it("serves a store and every page below it", () => {
    expect(storeRoute("/acme")).toEqual({ kind: "rewrite", pathname: "/s/acme" });
    expect(storeRoute("/acme/products/1")).toEqual({
      kind: "rewrite",
      pathname: "/s/acme/products/1",
    });
  });

  it("sends old links and capitals to the public address", () => {
    expect(storeRoute("/s/acme")).toEqual({ kind: "redirect", pathname: "/acme" });
    expect(storeRoute("/s/ACME/trade")).toEqual({ kind: "redirect", pathname: "/acme/trade" });
    expect(storeRoute("/Acme/about")).toEqual({ kind: "redirect", pathname: "/acme/about" });
  });

  it("leaves reserved words alone, also behind /s/", () => {
    for (const slug of [...reservedSlugs, "dealer", "dealer-help"]) {
      expect(storeRoute(`/${slug}`)).toBeNull();
      expect(storeRoute(`/${slug.toUpperCase()}/x`)).toBeNull();
      expect(storeRoute(`/s/${slug}`)).toBeNull();
    }
  });

  it("never points at another site", () => {
    for (const path of [
      "/",
      "/s",
      "/s/",
      "//evil.example",
      "/s//evil.example",
      "/s/\\evil",
      "/s/%2Fevil",
    ]) {
      expect(storeRoute(path)).toBeNull();
    }
  });

  it("leaves files and names that cannot be a store alone", () => {
    for (const path of [
      "/robots.txt",
      "/.well-known/x",
      "/_next/data",
      "/a--b",
      `/${"a".repeat(61)}`,
    ]) {
      expect(storeRoute(path)).toBeNull();
    }
  });

  it("has every top-level route in the reserved list", () => {
    const routes = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry) =>
          entry.name.startsWith("(") ? routes(join(dir, entry.name)) : [entry.name],
        );
    const found = routes("app");
    expect(found).toContain("w");
    expect(found.filter((name) => !isReservedSlug(name))).toEqual([]);
    const files = existsSync("public") ? readdirSync("public") : [];
    expect(files.filter((name) => storeRoute(`/${name}`))).toEqual([]);
  });
});
