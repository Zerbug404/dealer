import { describe, expect, it } from "vitest";
import {
  billingSettingsInput,
  defaultBillingSettings,
  maxFooterLength,
  readBillingSettings,
} from "./billing-settings";

const input = {
  invoiceLabel: "bill",
  vatEnabled: false,
  vatRate: "18",
  vatNumber: "",
  footer: "",
};

describe("reading billing settings", () => {
  it("fills every default for missing or broken settings", () => {
    expect(readBillingSettings(null)).toEqual(defaultBillingSettings);
    expect(readBillingSettings("x")).toEqual(defaultBillingSettings);
    expect(
      readBillingSettings({
        invoiceLabel: "receipt",
        vat: { enabled: "yes", rateBp: 1.5, number: "" },
        footer: "",
      }),
    ).toEqual(defaultBillingSettings);
    expect(readBillingSettings({ vat: "on" }).vat).toEqual(defaultBillingSettings.vat);
  });

  it("keeps valid saved values", () => {
    const saved = {
      invoiceLabel: "invoice",
      vat: { enabled: true, rateBp: 1250, number: "123456789-7000" },
      footer: "Bank: BOC 123",
    };
    expect(readBillingSettings(saved)).toEqual(saved);
  });
});

describe("saving billing settings", () => {
  it("reads the VAT rate as basis points and tidies text", () => {
    expect(
      billingSettingsInput.parse({
        ...input,
        invoiceLabel: "invoice",
        vatEnabled: true,
        vatRate: "12.5 %",
        vatNumber: "  123   456 ",
        footer: " Bank: BOC\r\nAccount 123 ",
      }),
    ).toEqual({
      invoiceLabel: "invoice",
      vat: { enabled: true, rateBp: 1250, number: "123 456" },
      footer: "Bank: BOC\nAccount 123",
    });
  });

  it("stores empty text as none and ignores the rate while VAT is off", () => {
    expect(billingSettingsInput.parse({ ...input, vatRate: "abc" })).toEqual(
      defaultBillingSettings,
    );
  });

  it("needs a valid rate and a VAT number when VAT is on", () => {
    const rate = billingSettingsInput.safeParse({
      ...input,
      vatEnabled: true,
      vatRate: "100",
      vatNumber: "1",
    });
    expect(rate.error?.issues[0]).toMatchObject({ path: ["vatRate"] });
    const number = billingSettingsInput.safeParse({ ...input, vatEnabled: true });
    expect(number.error?.issues[0]).toMatchObject({
      path: ["vatNumber"],
      message: "Enter your VAT registration number.",
    });
  });

  it("refuses long or hidden text and unknown labels", () => {
    expect(
      billingSettingsInput.safeParse({ ...input, footer: "x".repeat(maxFooterLength + 1) }).success,
    ).toBe(false);
    expect(billingSettingsInput.safeParse({ ...input, footer: "a\u202Eb" }).success).toBe(false);
    expect(billingSettingsInput.safeParse({ ...input, vatNumber: "a\u0000" }).success).toBe(false);
    expect(billingSettingsInput.safeParse({ ...input, invoiceLabel: "receipt" }).success).toBe(
      false,
    );
  });
});

describe("hidden characters", () => {
  it("refuses separators, private use and lone surrogates", () => {
    for (const footer of ["a\u2028b", "a\u2029b", "a\uE000b", "a\uD800b"]) {
      expect(billingSettingsInput.safeParse({ ...input, footer }).success).toBe(false);
    }
  });
});

describe("Sinhala text", () => {
  it("keeps the zero-width joiner Sinhala needs", () => {
    const footer = "\u0DC1\u0DCA\u200D\u0DBB\u0DD3 \u0DBD\u0D82\u0D9A\u0DCF";
    expect(billingSettingsInput.parse({ ...input, footer }).footer).toBe(footer);
  });
});
