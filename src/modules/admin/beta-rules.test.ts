import { describe, expect, it } from "vitest";
import {
  betaListHref,
  betaPageDefaults,
  betaPageTextInput,
  betaRegistrationInput,
  parseBetaListQuery,
} from "./beta-rules";

const filled = {
  person: " Nimal Perera ",
  email: " Nimal@Gmail.com ",
  name: "Example Traders",
  whatsapp: "077 123 4567",
  city: "kandy",
  wants: "sell",
  businessType: "",
};
const problems = (change: object) =>
  betaRegistrationInput.safeParse({ ...filled, ...change }).error?.issues.map((i) => i.message);

describe("what a registration needs", () => {
  it("tidies the details and takes the known spelling of a town", () => {
    expect(betaRegistrationInput.parse(filled)).toEqual({
      person: "Nimal Perera",
      email: "nimal@gmail.com",
      name: "Example Traders",
      whatsapp: "+94771234567",
      city: "Kandy",
      wants: "sell",
      businessType: null,
    });
    expect(betaRegistrationInput.parse({ ...filled, businessType: "importer" }).businessType).toBe(
      "importer",
    );
  });

  it("says what is wrong with each field", () => {
    expect(problems({ person: " " })).toEqual(["Enter your name."]);
    expect(problems({ person: "a".repeat(81) })).toEqual(["Use 80 characters or fewer."]);
    expect(problems({ person: "Nimal\u202e" })).toHaveLength(1);
    expect(problems({ email: " " })?.[0]).toBe("Enter your Google email.");
    for (const email of ["nimal", "nimal@gmail", "a b@gmail.com"])
      expect(problems({ email })).toEqual(["Enter an email address like name@gmail.com."]);
    expect(problems({ name: "" })).toEqual(["Enter the business name."]);
    expect(problems({ whatsapp: "12" })?.[0]).toMatch(/^Enter a WhatsApp number/);
    expect(problems({ city: "" })).toEqual(["Enter the city."]);
    expect(problems({ wants: "" })).toEqual(["Choose what you want to do."]);
    expect(problems({ businessType: "bank" })).toEqual(["Choose a business type."]);
  });
});

describe("the words of the page", () => {
  it("does not save the standard words or empty ones", () => {
    expect(
      betaPageTextInput.parse({ heading: betaPageDefaults.heading, intro: " ", thanks: "Soon." }),
    ).toEqual({ heading: null, intro: null, thanks: "Soon." });
    expect(
      betaPageTextInput.safeParse({ heading: "a".repeat(81), intro: "", thanks: "" }).success,
    ).toBe(false);
  });
});

describe("the list's address", () => {
  const all = parseBetaListQuery({});

  it("falls back to everything for anything malformed", () => {
    expect(all).toEqual({
      tab: "all",
      search: "",
      city: "",
      type: null,
      wants: null,
      from: null,
      to: null,
      page: 1,
    });
    expect(
      parseBetaListQuery({
        status: "x",
        type: "bank",
        wants: "both",
        from: "2026-02-30",
        to: "soon",
        page: "-1",
      }),
    ).toEqual(all);
  });

  it("keeps filters in the address and reads them back", () => {
    const query = {
      ...all,
      tab: "contacted",
      search: "a&b",
      city: "Kandy",
      type: "importer",
      wants: "sell",
      from: "2026-12-01",
      page: 2,
    } as const;
    const href = betaListHref(query);
    expect(parseBetaListQuery(Object.fromEntries(new URL(href, "http://x").searchParams))).toEqual(
      query,
    );
    expect(betaListHref(all)).toBe("/admin/registrations");
  });

  it("puts dates the right way round", () => {
    expect(parseBetaListQuery({ from: "2026-12-31", to: "2026-12-01" })).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });
});
