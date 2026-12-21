import { z } from "zod";
import { parsePercentOff } from "./rules";

// What an owner types to create or edit a price list (M3 ticket 3). Safe to import
// in the browser: no database code here.

export const maxPriceLists = 20;
export const maxPriceListNameLength = 60;
export const maxPriceListLabelLength = 60;

const controlCharacters =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/;

function text(max: number, emptyMessage: string) {
  return z
    .string()
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(1, emptyMessage)
        .max(max, `Use ${max} characters or fewer.`)
        .refine((value) => !controlCharacters.test(value), "Use letters, numbers and punctuation."),
    );
}

const rawInput = z.object({
  name: z.string().max(200),
  label: z.string().max(200),
  rule: z.enum(["entered", "percent"]),
  percentOff: z.string().max(20),
  showRetailStrike: z.boolean(),
});

export type PriceListForm = z.input<typeof rawInput>;

export type PriceListValues = {
  name: string;
  label: string;
  /** Basis points off Retail, or null for entered prices only. */
  percentOffBp: number | null;
  showRetailStrike: boolean;
};

export const priceListInput = rawInput.transform((input, context): PriceListValues => {
  const name = text(maxPriceListNameLength, "Enter a name.").safeParse(input.name);
  if (!name.success) {
    context.addIssue({ code: "custom", path: ["name"], message: name.error.issues[0]!.message });
    return z.NEVER;
  }
  // An empty label uses the name.
  const label = text(maxPriceListLabelLength, "Enter a label.").safeParse(
    input.label.trim() ? input.label : input.name,
  );
  if (!label.success) {
    context.addIssue({ code: "custom", path: ["label"], message: label.error.issues[0]!.message });
    return z.NEVER;
  }
  if (name.data.toLowerCase() === "retail") {
    context.addIssue({
      code: "custom",
      path: ["name"],
      message: "Retail is your standard list. Choose another name.",
    });
    return z.NEVER;
  }
  let percentOffBp: number | null = null;
  if (input.rule === "percent") {
    percentOffBp = parsePercentOff(input.percentOff);
    if (percentOffBp === null) {
      context.addIssue({
        code: "custom",
        path: ["percentOff"],
        message: "Enter a percentage from 0.01 to 99.99.",
      });
      return z.NEVER;
    }
  }
  return {
    name: name.data,
    label: label.data,
    percentOffBp,
    showRetailStrike: input.showRetailStrike,
  };
});
