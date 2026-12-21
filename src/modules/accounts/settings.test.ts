import { describe, expect, it } from "vitest";
import { readStorefrontSettings } from "./settings";

const defaults = {
  accent: "green",
  announcement: "",
  sections: [
    { kind: "categories", enabled: true },
    { kind: "featured", enabled: true },
    { kind: "new_arrivals", enabled: true },
  ],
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
