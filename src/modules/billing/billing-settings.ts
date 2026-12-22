// Billing settings kept in businesses.settings.billing (client-safe). Every field has
// a default, so a business that never saved them gets plain bills without VAT.
// app.issue_bill reads the same keys (db/migrations/0019_bills.sql).
import { z } from "zod";
import { parsePercentOff } from "@/modules/pricing/rules";
import { defaultVatRateBp } from "./rules";
import type { BillLabel } from "./schema";

export const maxFooterLength = 500;
export const maxVatNumberLength = 40;

export type BillingSettings = {
  /** What the documents are called: "Bill" or "Invoice". */
  invoiceLabel: BillLabel;
  vat: {
    enabled: boolean;
    /** Basis points: 1,800 is 18 %. */
    rateBp: number;
    /** Null when not given. */
    number: string | null;
  };
  /** Printed at the end of every bill (bank details, terms); null for none. */
  footer: string | null;
};

export const defaultBillingSettings: BillingSettings = {
  invoiceLabel: "bill",
  vat: { enabled: false, rateBp: defaultVatRateBp, number: null },
  footer: null,
};

const stored = z.object({
  invoiceLabel: z.enum(["bill", "invoice"]).catch("bill"),
  vat: z
    .object({
      enabled: z.boolean().catch(false),
      rateBp: z.number().int().min(1).max(10_000).catch(defaultVatRateBp),
      number: z.string().min(1).max(maxVatNumberLength).nullable().catch(null),
    })
    .catch(defaultBillingSettings.vat),
  footer: z.string().min(1).max(maxFooterLength).nullable().catch(null),
});

/** Reads stored billing settings, replacing anything missing or invalid with defaults. */
export function readBillingSettings(value: unknown): BillingSettings {
  const object = value !== null && typeof value === "object" ? value : {};
  return stored.parse(object);
}

/** Text an owner typed, on one line where it must be, without hidden characters. */
const cleanText = (max: number, message: string, { multiline = false } = {}) =>
  z
    .string()
    .max(max * 2, message)
    .transform((text) =>
      (multiline ? text.replace(/\r\n?/g, "\n") : text.replace(/\s+/g, " ")).trim(),
    )
    .pipe(
      z
        .string()
        .max(max, message)
        .refine(
          // Format characters are refused, except the zero-width joiners Sinhala needs.
          (text) =>
            !/(?![\u200C\u200D])[\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]|[\u0000-\u0009\u000B-\u001F\u007F]/u.test(
              text,
            ),
          "Remove special characters.",
        ),
    );

/** What an owner saves from Settings. The VAT rate is typed as a percentage. */
export const billingSettingsInput = z
  .object({
    invoiceLabel: z.enum(["bill", "invoice"]),
    vatEnabled: z.boolean(),
    vatRate: z.string().max(20),
    vatNumber: cleanText(
      maxVatNumberLength,
      `Keep the VAT number to ${maxVatNumberLength} characters.`,
    ),
    footer: cleanText(maxFooterLength, `Keep the note to ${maxFooterLength} characters.`, {
      multiline: true,
    }),
  })
  .superRefine((input, context) => {
    if (input.vatEnabled && parsePercentOff(input.vatRate) === null) {
      context.addIssue({
        code: "custom",
        path: ["vatRate"],
        message: "Enter the VAT rate as a percentage, for example 18.",
      });
    }
    if (input.vatEnabled && input.vatNumber === "") {
      context.addIssue({
        code: "custom",
        path: ["vatNumber"],
        message: "Enter your VAT registration number.",
      });
    }
  })
  .transform((input): BillingSettings => ({
    invoiceLabel: input.invoiceLabel,
    vat: {
      enabled: input.vatEnabled,
      rateBp: parsePercentOff(input.vatRate) ?? defaultVatRateBp,
      number: input.vatNumber === "" ? null : input.vatNumber,
    },
    footer: input.footer === "" ? null : input.footer,
  }));
