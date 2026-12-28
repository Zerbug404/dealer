import { z } from "zod";
import { maxCents } from "@/lib/money";
import { maxPriceLists } from "@/modules/pricing/input";
import { maxOptionsPerProduct, maxSkuLength, normalizeSku, skuKey } from "./rules";

// Validation for products, shared by the product form, the server actions and
// (later) imports, so a product is checked the same way wherever it comes from.

export const maxVariantsPerProduct = 100;

const text = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`);
const count = (label: string) =>
  z
    .number({ error: `Enter ${label} as a whole number.` })
    .int(`Enter ${label} as a whole number.`)
    .min(1, `${label[0]!.toUpperCase()}${label.slice(1)} must be at least 1.`)
    .max(100_000, `${label[0]!.toUpperCase()}${label.slice(1)} is too large.`);
const stock = z
  .number({ error: "Enter a whole number." })
  .int("Enter a whole number.")
  .min(0, "Stock cannot be negative.")
  .max(100_000_000, "This number is too large.")
  .nullable();

export const variantInput = z.object({
  id: z.uuid().optional(),
  sku: z
    .string()
    .transform(normalizeSku)
    .pipe(
      z
        .string()
        .min(1, "Enter a SKU.")
        .max(maxSkuLength, `Use ${maxSkuLength} characters or fewer.`),
    ),
  barcode: text(64),
  options: z.record(z.string(), z.string().trim().max(50, "Use 50 characters or fewer.")),
  retailPrice: z
    .number({ error: "Enter a price." })
    .int("Enter a price.")
    .min(0, "The price cannot be negative.")
    .max(maxCents, "This price is too large."),
  stockQty: stock,
  lowStockLevel: stock,
  /**
   * Entered prices by price list id, in cents. When present, these are all of the
   * variant's entered prices: lists left out show their rule. Absent leaves them as
   * they are.
   */
  prices: z
    .record(
      z.uuid(),
      z
        .number({ error: "Enter a price." })
        .int("Enter a price.")
        .min(0, "The price cannot be negative.")
        .max(maxCents, "This price is too large."),
    )
    .refine(
      (entries) => Object.keys(entries).length <= maxPriceLists,
      "Too many price lists. Reload the page.",
    )
    .optional(),
});

// Control characters (Postgres cannot store NUL) and bidirectional overrides,
// which can make a name display as something else.
const unsafe = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

/** Whether a line of text shows as what it holds. */
export const displaysAsTyped = (text: string) => !unsafe.test(text);

export const productInput = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Enter a product name.")
      .max(200, "Use 200 characters or fewer."),
    description: text(5000),
    categoryId: z.uuid().nullable(),
    brand: text(80),
    tag: text(40),
    unit: z
      .string()
      .trim()
      .min(1, "Enter a unit, such as piece.")
      .max(20, "Use 20 characters or fewer.")
      // It is copied to orders and bills, where nobody can correct it.
      .refine(displaysAsTyped, "Type the unit again, without hidden characters."),
    packSize: count("pack size"),
    minOrderQty: count("minimum order"),
    status: z.enum(["active", "hidden"]),
    /** Shown in the store home Featured section. Left unchanged when absent. */
    featured: z.boolean().optional(),
    optionNames: z
      .array(z.string().trim().min(1, "Name the option.").max(30, "Use 30 characters or fewer."))
      .max(maxOptionsPerProduct, `Use at most ${maxOptionsPerProduct} options.`),
    variants: z
      .array(variantInput)
      .min(1, "Add at least one variant.")
      .max(maxVariantsPerProduct, `Use at most ${maxVariantsPerProduct} variants.`),
  })
  .superRefine((product, context) => {
    const names = product.optionNames.map((name) => name.toLowerCase());
    names.forEach((name, index) => {
      if (names.indexOf(name) !== index) {
        context.addIssue({
          code: "custom",
          path: ["optionNames", index],
          message: "Use each option once.",
        });
      }
    });
    if (product.optionNames.length === 0 && product.variants.length > 1) {
      context.addIssue({
        code: "custom",
        path: ["variants"],
        message: "Add an option such as Size to have more than one variant.",
      });
    }
    const combinations = new Map<string, number>();
    const skus = new Map<string, number>();
    const ids = new Set<string>();
    product.variants.forEach((variant, index) => {
      const keys = Object.keys(variant.options);
      const extra = keys.filter((key) => !product.optionNames.includes(key));
      if (extra.length > 0) {
        context.addIssue({
          code: "custom",
          path: ["variants", index, "options"],
          message: "Unknown option.",
        });
      }
      product.optionNames.forEach((name) => {
        if (!optionValue(variant.options, name)) {
          context.addIssue({
            code: "custom",
            path: ["variants", index, "options", name],
            message: `Enter a ${name.toLowerCase()}.`,
          });
        }
      });
      if (product.optionNames.length > 0) {
        const combination = product.optionNames
          .map((name) => optionValue(variant.options, name).toLowerCase())
          .join("\u0000");
        if (combinations.has(combination)) {
          context.addIssue({
            code: "custom",
            path: ["variants", index, "options"],
            message: "Another variant has the same options.",
          });
        } else combinations.set(combination, index);
      }
      if (variant.id) {
        if (ids.has(variant.id)) {
          context.addIssue({
            code: "custom",
            path: ["variants", index, "id"],
            message: "This variant appears twice. Reload the page.",
          });
        }
        ids.add(variant.id);
      }
      const key = skuKey(variant.sku);
      if (skus.has(key)) {
        context.addIssue({
          code: "custom",
          path: ["variants", index, "sku"],
          message: "Another variant has this SKU.",
        });
      } else skus.set(key, index);
    });
  });

/** An option value, read only from the object's own keys. */
export function optionValue(options: Record<string, string>, name: string): string {
  return Object.hasOwn(options, name) ? (options[name] ?? "") : "";
}

export type ProductInput = z.infer<typeof productInput>;
export type VariantInput = z.infer<typeof variantInput>;

/** Zod issues as messages keyed by path, such as "variants.0.sku". First message wins. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    errors[key] ??= issue.message;
  }
  return errors;
}
