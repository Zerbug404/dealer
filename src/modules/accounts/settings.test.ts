import { describe, expect, it } from "vitest";
import { mergeBanners, readStorefrontSettings, visibleBanners } from "./settings";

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

describe("banners", () => {
  it("are off and empty by default, and turning them off keeps the slides", () => {
    expect(readStorefrontSettings({}).banners).toEqual({ enabled: false, slides: [] });
    const stored = { enabled: false, slides: [{ path: file(1), alt: "Sale" }] };
    expect(readStorefrontSettings({ banners: stored }).banners).toEqual(stored);
    expect(visibleBanners(business, stored)).toEqual([]);
    expect(visibleBanners(business, { ...stored, enabled: true })).toEqual(stored.slides);
  });

  it("drop slides with bad paths, repeats and anything past 3", () => {
    const read = readStorefrontSettings({
      banners: {
        enabled: true,
        slides: [
          { path: "../../etc/passwd", alt: "" },
          { path: file(1), alt: "  One\n " },
          { path: file(1), alt: "again" },
          { path: file(2) },
          { path: file(3), alt: "x".repeat(200) },
          { path: file(4), alt: "" },
        ],
      },
    }).banners;
    expect(read).toEqual({
      enabled: true,
      slides: [
        { path: file(1), alt: "One" },
        { path: file(2), alt: "" },
        { path: file(3), alt: "" },
      ],
    });
    expect(readStorefrontSettings({ banners: "on" }).banners).toEqual({
      enabled: false,
      slides: [],
    });
  });

  it("show only the store's own files", () => {
    const slides = [
      { path: file(1), alt: "" },
      { path: file(2, other), alt: "" },
    ];
    expect(visibleBanners(business, { enabled: true, slides })).toEqual([slides[0]]);
  });

  it("merge saved order and descriptions with the stored slides only", () => {
    const stored = {
      enabled: false,
      slides: [
        { path: file(1), alt: "" },
        { path: file(2), alt: "" },
        { path: file(3), alt: "" },
      ],
    };
    expect(mergeBanners(stored, undefined)).toBe(stored);
    expect(
      mergeBanners(stored, {
        enabled: true,
        slides: [
          { path: file(3), alt: "Third" },
          { path: file(9), alt: "Not stored" },
          { path: file(1), alt: "First" },
        ],
      }),
    ).toEqual({
      enabled: true,
      slides: [
        { path: file(3), alt: "Third" },
        { path: file(1), alt: "First" },
        { path: file(2), alt: "" },
      ],
    });
  });
});
