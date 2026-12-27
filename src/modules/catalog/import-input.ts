import { z } from "zod";
import { maxCents } from "@/lib/money";
import { maxPriceLists } from "@/modules/pricing/input";
import { isAllowedImageUrl, maxImportVariantsPerProduct } from "./import-rules";
import {
  maxImagesPerProduct,
  maxOptionsPerProduct,
  maxSkuLength,
  normalizeSku,
  skuKey,
} from "./rules";
import { importModes } from "./schema";

// Server-side validation of import batches. The browser checks rows with
// import-rules.ts for the preview; the server never trusts that and checks every
// batch again here, with hard limits, before any rule or query runs.

/** Rows (variants) per server call (docs/decisions/0008). */
export const importBatchRows = 250;

const reserved = new Set(["__proto__", "constructor", "prototype"]);

// Control characters (Postgres cannot store NUL) and bidirectional overrides,
// which can make a name display as something else.
const unsafe = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
const unsafeLong = /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
const safe = (text: string) => !unsafe.test(text);

const optionName = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .refine(safe)
  .refine((name) => !reserved.has(name.toLowerCase()));
const line = z.int().min(1).max(10_000_000);
const optionalText = (max: number) => z.string().trim().min(1).max(max).refine(safe).optional();
const optionalCount = z.int().min(1).max(100_000).optional();
const optionalStock = z.int().min(0).max(100_000_000).optional();

const importVariantInput = z
  .object({
    line,
    sku: z.string().transform(normalizeSku).pipe(z.string().min(1).max(maxSkuLength).refine(safe)),
    skuGenerated: z.boolean(),
    // Pairs, not an object, so option names from a file never become object keys
    // before they are checked.
    options: z
      .array(z.tuple([optionName, z.string().trim().min(1).max(50).refine(safe)]))
      .max(maxOptionsPerProduct),
    barcode: optionalText(64),
    retailPrice: z.int().min(0).max(maxCents).optional(),
    stockQty: optionalStock,
    lowStockLevel: optionalStock,
    // Pairs, like options; list names are looked up inside the business when planning.
    listPrices: z
      .array(
        z.tuple([
          z.string().trim().min(1).max(60).refine(safe),
          z.int().min(0).max(maxCents).nullable(),
        ]),
      )
      .max(maxPriceLists)
      .refine(
        (pairs) => new Set(pairs.map(([name]) => name.toLowerCase())).size === pairs.length,
        "Repeated price list",
      )
      .optional(),
  })
  .strict();

export const importProductInput = z
  .object({
    line,
    name: z.string().trim().min(1).max(200).refine(safe),
    optionNames: z.array(optionName).max(maxOptionsPerProduct),
    fields: z
      .object({
        description: z
          .string()
          .trim()
          .min(1)
          .max(5000)
          .refine((text) => !unsafeLong.test(text))
          .optional(),
        category: optionalText(80),
        brand: optionalText(80),
        tag: optionalText(40),
        unit: optionalText(20),
        packSize: optionalCount,
        minOrderQty: optionalCount,
        status: z.enum(["active", "hidden"]).optional(),
      })
      .strict(),
    imageUrls: z
      .array(
        z
          .string()
          .max(2048)
          .refine((text) => URL.canParse(text) && isAllowedImageUrl(new URL(text)))
          .transform((text) => new URL(text).href),
      )
      .max(maxImagesPerProduct)
      .transform((urls) => [...new Set(urls)]),
    variants: z.array(importVariantInput).min(1).max(maxImportVariantsPerProduct),
  })
  .strict()
  .superRefine((product, context) => {
    const names = product.optionNames.map((name) => name.toLowerCase());
    if (new Set(names).size !== names.length) {
      context.addIssue({ code: "custom", path: ["optionNames"], message: "Repeated option" });
    }
    const combinations = new Set<string>();
    for (const [index, variant] of product.variants.entries()) {
      const keys = variant.options.map(([name]) => name.toLowerCase());
      if (keys.length !== names.length || keys.some((key, position) => key !== names[position])) {
        context.addIssue({
          code: "custom",
          path: ["variants", index, "options"],
          message: "Options",
        });
      }
      const combination = variant.options.map(([, value]) => value.toLowerCase()).join("\u0000");
      if (names.length > 0 && combinations.has(combination)) {
        context.addIssue({
          code: "custom",
          path: ["variants", index],
          message: "Repeated options",
        });
      }
      combinations.add(combination);
    }
    if (names.length === 0 && product.variants.length > 1) {
      context.addIssue({
        code: "custom",
        path: ["variants"],
        message: "One variant without options",
      });
    }
  });

export const importBatchInput = z
  .object({
    mode: z.enum(importModes),
    /** The unit of new products, for a file without a unit column. Saved products keep theirs. */
    newProductUnit: optionalText(20),
    products: z.array(importProductInput).min(1).max(importBatchRows),
  })
  .strict()
  .superRefine((batch, context) => {
    const rows = batch.products.reduce((sum, product) => sum + product.variants.length, 0);
    if (rows > importBatchRows) {
      context.addIssue({ code: "custom", path: ["products"], message: "Too many rows" });
    }
    const skus = new Set<string>();
    for (const product of batch.products) {
      for (const variant of product.variants) {
        const key = skuKey(variant.sku);
        if (skus.has(key)) {
          context.addIssue({ code: "custom", path: ["products"], message: "Repeated SKU" });
          return;
        }
        skus.add(key);
      }
    }
  });

export type ImportBatchInput = z.infer<typeof importBatchInput>;
export type ImportProductInput = z.infer<typeof importProductInput>;
