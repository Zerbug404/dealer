import { describe, expect, it } from "vitest";
import {
  businessDetailsInput,
  createBusinessInput,
  formatWhatsapp,
  normaliseWhatsapp,
  slugProblem,
  suggestSlug,
} from "./rules";

describe("suggestSlug", () => {
  it("turns a business name into a store address", () => {
    expect(suggestSlug("Perera & Sons (Pvt) Ltd")).toBe("perera-sons-pvt-ltd");
    expect(suggestSlug("  Café Lanka  ")).toBe("cafe-lanka");
    expect(suggestSlug("--ABC--")).toBe("abc");
  });

  it("keeps to 40 characters without a trailing hyphen", () => {
    const slug = suggestSlug("A very long business name that goes on and on and on");
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("slugProblem", () => {
  it("accepts valid addresses", () => {
    expect(slugProblem("abc")).toBeNull();
    expect(slugProblem("perera-sons-2")).toBeNull();
    expect(slugProblem("a".repeat(40))).toBeNull();
  });

  it("refuses bad lengths, characters and hyphens", () => {
    expect(slugProblem("ab")).toMatch(/3 to 40/);
    expect(slugProblem("a".repeat(41))).toMatch(/3 to 40/);
    expect(slugProblem("Perera")).toMatch(/lowercase/);
    expect(slugProblem("perera_sons")).toMatch(/lowercase/);
    expect(slugProblem("-perera")).toMatch(/Start and end/);
    expect(slugProblem("perera-")).toMatch(/Start and end/);
    expect(slugProblem("perera--sons")).toMatch(/two hyphens/);
  });

  it("refuses reserved words, including every top-level route", () => {
    for (const slug of [
      "admin",
      "api",
      "auth",
      "sign-in",
      "terms",
      "privacy",
      "sitemap",
      "dealer",
      "dealer-official",
    ]) {
      expect(slugProblem(slug)).toMatch(/reserved/);
    }
  });
});

describe("normaliseWhatsapp", () => {
  it("reads Sri Lankan numbers in local and international forms", () => {
    for (const input of [
      "077 123 4567",
      "0771234567",
      "077-123-4567",
      "+94 77 123 4567",
      "94771234567",
      "0094771234567",
      "+94 (0)77 123 4567",
    ]) {
      expect(normaliseWhatsapp(input)).toBe("+94771234567");
    }
  });

  it("reads international numbers", () => {
    expect(normaliseWhatsapp("+44 7700 900123")).toBe("+447700900123");
    expect(normaliseWhatsapp("00971 50 123 4567")).toBe("+971501234567");
  });

  it("refuses numbers that are not valid", () => {
    for (const input of [
      "",
      "12345",
      "771234567",
      "077123456",
      "+94 77 123 45",
      "+0 123 456 789",
      "abc",
    ]) {
      expect(normaliseWhatsapp(input)).toBeNull();
    }
  });
});

describe("createBusinessInput", () => {
  const valid = {
    name: " Perera Traders ",
    slug: "Perera-Traders",
    whatsapp: "077 123 4567",
    businessType: "wholesaler",
    city: " Colombo ",
  };

  it("cleans valid input", () => {
    expect(createBusinessInput.parse(valid)).toEqual({
      name: "Perera Traders",
      slug: "perera-traders",
      whatsapp: "+94771234567",
      businessType: "wholesaler",
      city: "Colombo",
    });
  });

  it("saves a known town in its standard spelling, and any other place as typed", () => {
    expect(createBusinessInput.parse({ ...valid, city: " kattankudi " }).city).toBe("Kattankudy");
    expect(createBusinessInput.parse({ ...valid, city: "Chennai" }).city).toBe("Chennai");
  });

  it("refuses hidden characters in names, but not the joiners Sinhala needs", () => {
    const valid = {
      name: "Perera Traders",
      slug: "perera",
      whatsapp: "0771234567",
      businessType: "wholesaler",
      city: "Kandy",
    };
    const ok = (change: object) => createBusinessInput.safeParse({ ...valid, ...change }).success;
    expect(ok({ name: "\u0DC1\u0DCA\u200D\u0DBB\u0DD3 Traders" })).toBe(true);
    for (const hidden of ["\u202e", "\u200f", "\u2066", "\u200b", "\ufeff", "\u0007", "\u2028"]) {
      expect(ok({ name: `Perera${hidden}Traders` })).toBe(false);
      expect(ok({ city: `Kan${hidden}dy` })).toBe(false);
      expect(
        businessDetailsInput.safeParse({
          ...valid,
          legalName: `Perera${hidden}Ltd`,
          address: "",
          description: "",
        }).success,
      ).toBe(false);
    }
  });

  it("names each field that is wrong", () => {
    const result = createBusinessInput.safeParse({
      name: "",
      slug: "admin",
      whatsapp: "123",
      businessType: "bank",
      city: "",
    });
    expect(result.success).toBe(false);
    const fields = result.error!.issues.map((issue) => issue.path[0]);
    expect(fields.sort()).toEqual(["businessType", "city", "name", "slug", "whatsapp"]);
  });
});

describe("formatWhatsapp", () => {
  it("spaces Sri Lankan numbers and leaves others as stored", () => {
    expect(formatWhatsapp("+94771234567")).toBe("+94 77 123 4567");
    expect(formatWhatsapp("+447700900123")).toBe("+447700900123");
  });
});
