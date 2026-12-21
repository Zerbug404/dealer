import { describe, expect, it } from "vitest";
import {
  isBannerLink,
  mergeBanners,
  readStorefrontSettings,
  storefrontSettingsInput,
  visibleBanners,
} from "./settings";

const defaults = {
  accent: "green",
  announcement: "",
  sections: [
    { kind: "categories", enabled: true },
    { kind: "featured", enabled: true },
    { kind: "new_arrivals", enabled: true },
  ],
  banners: { enabled: false, slides: [] },
};

describe("readStorefrontSettings", () => {
  it("fills every default for missing or broken settings", () => {
    expect(readStorefrontSettings(null)).toEqual(defaults);
    expect(readStorefrontSettings({})).toEqual(defaults);
    expect(readStorefrontSettings({ accent: "neon", announcement: 5, sections: "x" })).toEqual(
      defaults,
    );
  });

  it("keeps a valid announcement, tidied, and drops one that is too long", () => {
    expect(
      readStorefrontSettings({ announcement: "  Free  delivery\nin Colombo " }).announcement,
    ).toBe("Free delivery in Colombo");
    expect(readStorefrontSettings({ announcement: "x".repeat(121) }).announcement).toBe("");
  });

  it("keeps the stored section order, drops unknown or repeated ones and adds missing ones", () => {
    expect(
      readStorefrontSettings({
        sections: [
          { kind: "new_arrivals", enabled: false },
          { kind: "banners", enabled: true },
          { kind: "new_arrivals", enabled: true },
          { kind: "featured", enabled: true },
          "junk",
        ],
      }).sections,
    ).toEqual([
      { kind: "new_arrivals", enabled: false },
      { kind: "featured", enabled: true },
      { kind: "categories", enabled: true },
    ]);
  });
});

const business = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const file = (n: number, owner = business) =>
  `${owner}/${String(n).repeat(8)}-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
const slideAt = (path: string, alt = "", link = "", label = "") => ({ path, alt, link, label });

describe("banners", () => {
  it("are off and empty by default, and turning them off keeps the slides", () => {
    expect(readStorefrontSettings({}).banners).toEqual({ enabled: false, slides: [] });
    const stored = {
      enabled: false,
      slides: [{ path: file(1), alt: "Sale", link: "/s/acme/products", label: "Shop now" }],
    };
    expect(readStorefrontSettings({ banners: stored }).banners).toEqual(stored);
    expect(visibleBanners(business, stored)).toEqual([]);
    expect(visibleBanners(business, { ...stored, enabled: true })).toEqual(stored.slides);
  });

  it("drop slides with bad paths, repeats and anything past 6", () => {
    const read = readStorefrontSettings({
      banners: {
        enabled: true,
        slides: [
          { path: "../../etc/passwd", alt: "" },
          { path: file(1), alt: "  One\n " },
          { path: file(1), alt: "again" },
          { path: file(2) },
          { path: file(3), alt: "x".repeat(200) },
          ...[4, 5, 6, 7].map((n) => ({ path: file(n), alt: "" })),
        ],
      },
    }).banners;
    expect(read.slides.map((slide) => slide.path)).toEqual([1, 2, 3, 4, 5, 6].map((n) => file(n)));
    expect(read.slides.slice(0, 3)).toEqual([
      { path: file(1), alt: "One", link: "", label: "" },
      { path: file(2), alt: "", link: "", label: "" },
      { path: file(3), alt: "", link: "", label: "" },
    ]);
    expect(readStorefrontSettings({ banners: "on" }).banners).toEqual({
      enabled: false,
      slides: [],
    });
  });

  it("keep only safe links, and a link only together with its button text", () => {
    const slide = (link: string, label = "Shop now") =>
      readStorefrontSettings({
        banners: { enabled: true, slides: [{ path: file(1), link, label }] },
      }).banners.slides[0];
    expect(slide("https://dealer.lk/acme/products?c=1")).toMatchObject({
      link: "https://dealer.lk/acme/products?c=1",
      label: "Shop now",
    });
    expect(slide("/s/acme/products")).toMatchObject({ link: "/s/acme/products" });
    // Web addresses are stored in their normal form.
    expect(slide("https://Dealer.LK")).toMatchObject({ link: "https://dealer.lk/" });
    expect(slide("/%2F/evil.example")).toMatchObject({ link: "/%2F/evil.example" });
    for (const bad of [
      "javascript:alert(1)",
      "http://dealer.lk",
      "//evil.example",
      "/\\evil.example",
      "https://user:pass@evil.example",
      "mailto:a@b.c",
      "data:text/html,x",
      "products",
      "/\u0000",
      "/\u202ex",
      "/a\tb",
      "https://dealer.lk/\u202e",
    ]) {
      expect(slide(bad), bad).toMatchObject({ link: "", label: "" });
    }
    expect(slide("https://dealer.lk", "")).toMatchObject({ link: "", label: "" });
    expect(isBannerLink(`https://dealer.lk/${"a".repeat(500)}`)).toBe(false);
  });

  it("show only the store's own files", () => {
    const slides = [slideAt(file(1)), slideAt(file(2, other))];
    expect(visibleBanners(business, { enabled: true, slides })).toEqual([slides[0]]);
  });

  it("merge saved order, descriptions and links with the stored slides only", () => {
    const stored = { enabled: false, slides: [1, 2, 3].map((n) => slideAt(file(n))) };
    expect(mergeBanners(stored, undefined)).toBe(stored);
    expect(
      mergeBanners(stored, {
        enabled: true,
        slides: [
          slideAt(file(3), "Third", "/s/acme/products", "Shop now"),
          slideAt(file(9), "Not stored"),
          slideAt(file(1), "First"),
        ],
      }),
    ).toEqual({
      enabled: true,
      slides: [
        slideAt(file(3), "Third", "/s/acme/products", "Shop now"),
        slideAt(file(1), "First"),
        slideAt(file(2)),
      ],
    });
  });

  it("refuse a saved link without button text, button text without a link, and unsafe links", () => {
    const save = (link: string, label: string) =>
      storefrontSettingsInput.safeParse({
        accent: "green",
        announcement: "",
        sections: [
          { kind: "categories", enabled: true },
          { kind: "featured", enabled: true },
          { kind: "new_arrivals", enabled: true },
        ],
        banners: { enabled: true, slides: [{ path: file(1), alt: "", link, label }] },
      });
    expect(save(" https://dealer.lk/acme ", " Shop  now ").data?.banners?.slides[0]).toEqual(
      slideAt(file(1), "", "https://dealer.lk/acme", "Shop now"),
    );
    expect(save("", "").success).toBe(true);
    expect(save("https://dealer.lk", "").error?.issues[0]?.message).toBe(
      "Add button text for the link.",
    );
    expect(save("", "Shop now").success).toBe(false);
    expect(save("javascript:alert(1)", "Shop now").success).toBe(false);
    expect(save("https://dealer.lk", "x".repeat(31)).success).toBe(false);
  });
});
