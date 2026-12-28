import { describe, expect, it } from "vitest";
import {
  bannerFiles,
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
const slideAt = (path: string, alt = "", link = "", label = "", phonePath = "") => ({
  path,
  phonePath,
  alt,
  link,
  label,
  phoneSide: "middle" as const,
  waiting: false,
});

describe("banners", () => {
  it("are off and empty by default, and turning them off keeps the slides", () => {
    expect(readStorefrontSettings({}).banners).toEqual({ enabled: false, slides: [] });
    const stored = {
      enabled: false,
      slides: [slideAt(file(1), "Sale", "/s/acme/products", "Shop now", file(2))],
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
      slideAt(file(1), "One"),
      slideAt(file(2)),
      slideAt(file(3)),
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
    const slides = [
      slideAt(file(1), "", "", "", file(3, other)),
      slideAt(file(2, other)),
      slideAt(file(4), "", "", "", file(5)),
    ];
    expect(visibleBanners(business, { enabled: true, slides })).toEqual([
      slideAt(file(1)),
      slides[2],
    ]);
    expect(bannerFiles({ enabled: false, slides })).toEqual([
      file(1),
      file(3, other),
      file(2, other),
      file(4),
      file(5),
    ]);
  });

  it("keep a phone picture only when it is a new file of its own", () => {
    const read = readStorefrontSettings({
      banners: {
        enabled: true,
        slides: [
          { path: file(1), phonePath: file(1) },
          { path: file(2), phonePath: file(3) },
          { path: file(3), phonePath: "../x.webp" },
          { path: file(4), phonePath: file(3) },
        ],
      },
    }).banners.slides;
    // A phone picture that is another slide's wide picture is dropped, not the slide.
    expect(read.map((slide) => [slide.path, slide.phonePath])).toEqual([
      [file(1), ""],
      [file(2), ""],
      [file(3), ""],
      [file(4), ""],
    ]);
    const twice = readStorefrontSettings({
      banners: {
        enabled: true,
        slides: [
          { path: file(1), phonePath: file(5) },
          { path: file(2), phonePath: file(5) },
        ],
      },
    }).banners.slides;
    expect(twice.map((slide) => slide.phonePath)).toEqual([file(5), ""]);
  });

  it("merge saved order, descriptions and links with the stored slides only", () => {
    const stored = {
      enabled: false,
      slides: [slideAt(file(1)), slideAt(file(2)), slideAt(file(3), "", "", "", file(7))],
    };
    expect(mergeBanners(stored, undefined)).toBe(stored);
    expect(
      mergeBanners(stored, {
        enabled: true,
        slides: [
          slideAt(file(3), "Third", "/s/acme/products", "Shop now", file(8)),
          slideAt(file(9), "Not stored"),
          slideAt(file(1), "First"),
        ],
      }),
    ).toEqual({
      enabled: true,
      // The stored phone picture stays; the form never sets one.
      slides: [
        slideAt(file(3), "Third", "/s/acme/products", "Shop now", file(7)),
        slideAt(file(1), "First"),
        slideAt(file(2)),
      ],
    });
  });

  it("wait for a save before buyers see them, and keep the side phones show", () => {
    const stored = {
      enabled: true,
      slides: [
        slideAt(file(1)),
        { ...slideAt(file(2)), waiting: true },
        { ...slideAt(file(3)), waiting: true },
      ],
    };
    // Slides stored before this field existed were already on the store.
    expect(
      readStorefrontSettings({
        banners: {
          enabled: true,
          slides: [{ path: file(1) }, { path: file(2), waiting: true, phoneSide: "top" }],
        },
      }).banners.slides,
    ).toEqual([slideAt(file(1)), { ...slideAt(file(2)), waiting: true }]);
    expect(visibleBanners(business, stored).map((slide) => slide.path)).toEqual([file(1)]);
    // Saving shows what the form knew of; one added in another tab goes on waiting.
    const merged = mergeBanners(stored, {
      enabled: true,
      slides: [
        { path: file(2), alt: "", link: "", label: "", phoneSide: "left" },
        { path: file(1), alt: "", link: "", label: "", phoneSide: "middle" },
      ],
    });
    expect(merged.slides).toEqual([
      { ...slideAt(file(2)), phoneSide: "left" },
      slideAt(file(1)),
      { ...slideAt(file(3)), waiting: true },
    ]);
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
    // The form never carries a phone picture.
    expect(save(" https://dealer.lk/acme ", " Shop  now ").data?.banners?.slides[0]).toEqual({
      path: file(1),
      alt: "",
      link: "https://dealer.lk/acme",
      label: "Shop now",
      phoneSide: "middle",
    });
    expect(save("", "").success).toBe(true);
    expect(save("https://dealer.lk", "").error?.issues[0]?.message).toBe(
      "Add button text for the link.",
    );
    expect(save("", "Shop now").success).toBe(false);
    expect(save("javascript:alert(1)", "Shop now").success).toBe(false);
    expect(save("https://dealer.lk", "x".repeat(31)).success).toBe(false);
  });
});
