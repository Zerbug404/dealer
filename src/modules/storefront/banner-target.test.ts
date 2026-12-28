import { describe, expect, it } from "vitest";
import { isBannerLink } from "@/modules/accounts/settings";
import { bannerTargetLink, readBannerTarget, type BannerTarget } from "./banner-target";

const id = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("banner targets", () => {
  it("turn into links the store accepts and read back the same", () => {
    const targets: [BannerTarget, string][] = [
      [{ kind: "products" }, "/acme/products"],
      [{ kind: "category", slug: "pots-pans" }, "/acme/products?category=pots-pans"],
      [{ kind: "product", id }, `/acme/products/${id}`],
      [{ kind: "address", link: "https://example.com/sale" }, "https://example.com/sale"],
    ];
    for (const [target, link] of targets) {
      expect(bannerTargetLink("acme", target)).toBe(link);
      expect(isBannerLink(link)).toBe(true);
      expect(readBannerTarget("acme", link)).toEqual(target);
    }
    expect(bannerTargetLink("acme", { kind: "none" })).toBe("");
    expect(readBannerTarget("acme", "")).toEqual({ kind: "none" });
  });

  it("keep every other link as the address it is", () => {
    for (const link of [
      "/other/products",
      `/other/products/${id}`,
      "/acme/products?category=pots&stock=in",
      "/acme/products?q=lamp",
      "/acme/products/not-an-id",
      "/acme/about",
      "/acme/productsale",
    ]) {
      expect(readBannerTarget("acme", link), link).toEqual({ kind: "address", link });
    }
  });
});
