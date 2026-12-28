import { and, eq, inArray, sql } from "drizzle-orm";
import { type BusinessContext, withBusiness } from "@/lib/tenancy";
import type { ImportBatchInput, ImportProductInput } from "./import-input";
import {
  enteredPricesIn,
  priceListIdsByName,
  type EnteredPrices,
} from "@/modules/pricing/price-entries";
import { maxImportVariantsPerProduct } from "./import-rules";
import { nameKey, skuKey, variantLabel } from "./rules";
import { categories, products, productVariants, type ProductStatus } from "./schema";

// Planning an import batch: which rows create, update, leave alone or skip
// products, and why a row cannot be imported. The preview shows the plan; the
// save step (ticket 7) carries it out in the same transaction that made it.

export type RowOutcome = "new" | "updated" | "unchanged" | "skipped" | "error";
export type RowResult = { line: number; outcome: RowOutcome; message?: string };

type StoredProduct = {
  id: string;
  name: string;
  description: string;
  categoryId: string | null;
  brand: string;
  tag: string;
  unit: string;
  packSize: number;
  minOrderQty: number;
  status: ProductStatus;
  optionNames: string[];
  images: string[];
};

type StoredVariant = {
  id: string;
  productId: string;
  sku: string;
  barcode: string;
  options: Record<string, string>;
  retailPrice: number;
  stockQty: number | null;
  lowStockLevel: number | null;
};

export type VariantWrite = {
  line: number;
  /** Existing variant to update, or null to insert. */
  id: string | null;
  sku: string;
  options: Record<string, string>;
  /** True when the stored option values differ from the file's (letter case ignored). */
  optionsChanged: boolean;
  changes: Partial<Pick<StoredVariant, "barcode" | "retailPrice" | "stockQty" | "lowStockLevel">>;
  /** Entered prices to set and remove, by price list id. */
  prices: { set: EnteredPrices; remove: string[] };
};

export type ProductWrite = {
  /** Existing product to update, or null to create. */
  id: string | null;
  line: number;
  name: string;
  optionNames: string[];
  /** Category name to use; created when it does not exist. */
  category?: string;
  changes: Partial<Omit<StoredProduct, "id" | "categoryId" | "images" | "optionNames">>;
  categoryChanged: boolean;
  imageUrls: string[];
  /** Photos that buyers stop seeing, because this hides the product. */
  hiddenPhotos: string[];
  variants: VariantWrite[];
};

export type ImportPlan = { rows: RowResult[]; writes: ProductWrite[] };

const lower = (text: string) => text.toLowerCase();

function optionsRecord(product: ImportProductInput, pairs: [string, string][], names: string[]) {
  // Keyed by the stored product's option names, in their letter case.
  return Object.fromEntries(
    pairs.map(([, value], index) => [names[index] ?? product.optionNames[index]!, value]),
  );
}

function sameNames(a: string[], b: string[]) {
  return a.length === b.length && a.every((name, index) => lower(name) === lower(b[index]!));
}

function combination(options: Record<string, string>, names: string[]) {
  return names
    .map((name) => lower(Object.hasOwn(options, name) ? String(options[name]) : ""))
    .join("\u0000");
}

/** Whether a row without a SKU describes this saved variant: same name, same option values. */
function isSameItem(
  product: ImportProductInput,
  pairs: [string, string][],
  owner: StoredProduct,
  options: Record<string, string>,
) {
  if (nameKey(product.name) !== nameKey(owner.name)) return false;
  // Different option names get their own, clearer message later.
  if (!sameNames(product.optionNames, owner.optionNames)) return true;
  const names = owner.optionNames;
  return combination(optionsRecord(product, pairs, names), names) === combination(options, names);
}

function itemName(owner: StoredProduct, options: Record<string, string>) {
  const label = variantLabel(owner.optionNames, options);
  return label ? `${owner.name} (${label})` : owner.name;
}

/**
 * Works out what a batch would do, reading only this business's rows. With
 * `lock`, imports into this business are serialised until the transaction ends,
 * so the plan stays true while it is saved.
 */
export async function planImportBatch(
  { tx, businessId }: Pick<BusinessContext, "tx" | "businessId">,
  batch: ImportBatchInput,
  { lock = false }: { lock?: boolean } = {},
): Promise<ImportPlan> {
  if (lock) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('import:' || ${businessId}))`);
  }
  const keys = batch.products.flatMap((product) => product.variants.map((variant) => variant.sku));
  // Lower-case on both sides in SQL, so matching agrees with the unique index.
  const matched = await tx
    .select({ productId: productVariants.productId })
    .from(productVariants)
    .where(
      and(
        eq(productVariants.businessId, businessId),
        sql`lower(${productVariants.sku}) in (select lower(k) from unnest(${sql.param(keys)}::text[]) as k)`,
      ),
    );
  const productIds = [...new Set(matched.map((row) => row.productId))];

  const storedProducts = new Map<string, StoredProduct>();
  const variantsByProduct = new Map<string, StoredVariant[]>();
  const variantsBySku = new Map<string, StoredVariant>();
  if (productIds.length > 0) {
    const productRows = await tx
      .select({
        id: products.id,
        name: products.name,
        description: products.description,
        categoryId: products.categoryId,
        brand: products.brand,
        tag: products.tag,
        unit: products.unit,
        packSize: products.packSize,
        minOrderQty: products.minOrderQty,
        status: products.status,
        optionNames: products.optionNames,
        images: products.images,
      })
      .from(products)
      .where(and(eq(products.businessId, businessId), inArray(products.id, productIds)));
    for (const row of productRows) storedProducts.set(row.id, row);
    const variantRows = await tx
      .select({
        id: productVariants.id,
        productId: productVariants.productId,
        sku: productVariants.sku,
        barcode: productVariants.barcode,
        options: productVariants.options,
        retailPrice: productVariants.retailPrice,
        stockQty: productVariants.stockQty,
        lowStockLevel: productVariants.lowStockLevel,
      })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.businessId, businessId),
          inArray(productVariants.productId, productIds),
        ),
      );
    for (const row of variantRows) {
      variantsByProduct.set(row.productId, [...(variantsByProduct.get(row.productId) ?? []), row]);
      variantsBySku.set(skuKey(row.sku), row);
    }
  }

  // Price list columns name lists; only this business's lists other than Retail count.
  const listNames = batch.products.flatMap((product) =>
    product.variants.flatMap((variant) => (variant.listPrices ?? []).map(([name]) => name)),
  );
  const listIds = await priceListIdsByName(tx, businessId, listNames);
  const entered =
    listIds.size > 0
      ? await enteredPricesIn(
          tx,
          businessId,
          [...variantsBySku.values()].map((variant) => variant.id),
        )
      : new Map<string, EnteredPrices>();

  const categoryIds = [
    ...new Set(
      [...storedProducts.values()].flatMap((row) => (row.categoryId ? [row.categoryId] : [])),
    ),
  ];
  const categoryRows =
    categoryIds.length === 0
      ? []
      : await tx
          .select({ id: categories.id, name: categories.name })
          .from(categories)
          .where(and(eq(categories.businessId, businessId), inArray(categories.id, categoryIds)));
  const categoryNames = new Map(categoryRows.map((row) => [row.id, row.name]));
  // Saved products already used by an earlier product in this batch, with its first row.
  const targets = new Map<string, number>();

  const rows: RowResult[] = [];
  const writes: ProductWrite[] = [];

  for (const wanted of batch.products) {
    const fail = (line: number, message: string) => rows.push({ line, outcome: "error", message });

    // A SKU made from the name is only a guess at which product the row means. It
    // may update a saved product with the same name and options, never another one.
    const product = { ...wanted, variants: [] as typeof wanted.variants };
    // The saved product a refused row belongs to, so its other rows still join it.
    let refusedFrom: string | null = null;
    for (const variant of wanted.variants) {
      const match = variant.skuGenerated ? variantsBySku.get(skuKey(variant.sku)) : undefined;
      const owner = match && storedProducts.get(match.productId);
      if (match && owner && !isSameItem(wanted, variant.options, owner, match.options)) {
        if (nameKey(wanted.name) === nameKey(owner.name)) refusedFrom = owner.id;
        fail(
          variant.line,
          `This row has no SKU, and the one made from its name (${variant.sku}) already belongs to ${itemName(owner, match.options)}. Add a SKU to this row.`,
        );
      } else product.variants.push(variant);
    }
    if (product.variants.length === 0) continue;

    const found = product.variants.map((variant) => variantsBySku.get(skuKey(variant.sku)));
    const targetId = found.find(Boolean)?.productId ?? refusedFrom;
    const stored = targetId ? storedProducts.get(targetId)! : null;

    if (targetId && targets.has(targetId)) {
      for (const variant of product.variants) {
        fail(
          variant.line,
          `This product is also on row ${targets.get(targetId)}. Give its rows the same name and options.`,
        );
      }
      continue;
    }
    if (targetId) targets.set(targetId, product.line);

    if (
      stored &&
      product.optionNames.length > 0 &&
      !sameNames(stored.optionNames, product.optionNames)
    ) {
      for (const variant of product.variants) {
        fail(
          variant.line,
          stored.optionNames.length > 0
            ? `${stored.name} uses the options ${stored.optionNames.join(", ")}. Use the same option names.`
            : `${stored.name} has no options. Leave the option columns empty for it.`,
        );
      }
      continue;
    }
    if (stored && product.optionNames.length === 0 && stored.optionNames.length > 0) {
      for (const variant of product.variants) {
        fail(
          variant.line,
          `${stored.name} has options (${stored.optionNames.join(", ")}). Add them to this row.`,
        );
      }
      continue;
    }
    const names = stored ? stored.optionNames : product.optionNames;

    const write: ProductWrite = {
      id: stored?.id ?? null,
      line: product.line,
      name: product.name,
      optionNames: names,
      changes: {},
      categoryChanged: false,
      imageUrls: stored && stored.images.length > 0 ? [] : product.imageUrls,
      hiddenPhotos: [],
      variants: [],
    };

    // Product fields: only those in the file, and only when they differ.
    if (stored) {
      if (product.name !== stored.name) write.changes.name = product.name;
      for (const key of [
        "description",
        "brand",
        "tag",
        "unit",
        "packSize",
        "minOrderQty",
        "status",
      ] as const) {
        const value = product.fields[key];
        if (value !== undefined && value !== stored[key]) {
          (write.changes as Record<string, unknown>)[key] = value;
        }
      }
      if (write.changes.status === "hidden") write.hiddenPhotos = stored.images;
      const current = stored.categoryId ? categoryNames.get(stored.categoryId) : undefined;
      if (product.fields.category && lower(product.fields.category) !== lower(current ?? "")) {
        write.category = product.fields.category;
        write.categoryChanged = true;
      }
    } else {
      write.changes = {
        ...(batch.newProductUnit ? { unit: batch.newProductUnit } : {}),
        ...product.fields,
      };
      delete (write.changes as Record<string, unknown>).category;
      if (product.fields.category) {
        write.category = product.fields.category;
        write.categoryChanged = true;
      }
    }
    const productChanged = Object.keys(write.changes).length > 0 || write.categoryChanged;

    const existingCombinations = new Map<string, StoredVariant>();
    for (const variant of stored ? (variantsByProduct.get(stored.id) ?? []) : []) {
      existingCombinations.set(combination(variant.options, names), variant);
    }
    let variantCount = stored ? (variantsByProduct.get(stored.id)?.length ?? 0) : 0;
    let firstRow = true;

    for (const [index, variant] of product.variants.entries()) {
      const match = found[index];
      const options = optionsRecord(product, variant.options, names);
      const unknownList = (variant.listPrices ?? []).find(
        ([name]) => !listIds.has(name.toLowerCase()),
      );
      if (unknownList) {
        fail(
          variant.line,
          `There is no price list called ${unknownList[0]}. Add it on the Price lists page, or leave its column out.`,
        );
        continue;
      }
      const own = match ? (entered.get(match.id) ?? {}) : {};
      const prices: VariantWrite["prices"] = { set: {}, remove: [] };
      for (const [name, price] of variant.listPrices ?? []) {
        const listId = listIds.get(name.toLowerCase())!;
        if (price === null) {
          if (own[listId] !== undefined) prices.remove.push(listId);
        } else if (own[listId] !== price) prices.set[listId] = price;
      }
      const pricesChanged = Object.keys(prices.set).length > 0 || prices.remove.length > 0;
      if (match && match.productId !== targetId) {
        const other = storedProducts.get(match.productId);
        fail(
          variant.line,
          `SKU ${variant.sku} belongs to another product (${other?.name ?? "unknown"}).`,
        );
        continue;
      }
      if (match) {
        const changes: VariantWrite["changes"] = {};
        if (variant.barcode !== undefined && variant.barcode !== match.barcode)
          changes.barcode = variant.barcode;
        if (variant.retailPrice !== undefined && variant.retailPrice !== match.retailPrice) {
          changes.retailPrice = variant.retailPrice;
        }
        if (variant.stockQty !== undefined && variant.stockQty !== match.stockQty)
          changes.stockQty = variant.stockQty;
        if (variant.lowStockLevel !== undefined && variant.lowStockLevel !== match.lowStockLevel) {
          changes.lowStockLevel = variant.lowStockLevel;
        }
        const clash = existingCombinations.get(combination(options, names));
        const optionsChanged = combination(options, names) !== combination(match.options, names);
        if (optionsChanged && clash && clash.id !== match.id) {
          fail(
            variant.line,
            `${stored?.name ?? product.name} already has these options on SKU ${clash.sku}.`,
          );
          continue;
        }
        const changed =
          Object.keys(changes).length > 0 ||
          optionsChanged ||
          pricesChanged ||
          (firstRow && productChanged);
        write.variants.push({
          line: variant.line,
          id: match.id,
          sku: match.sku,
          options,
          optionsChanged,
          changes,
          prices,
        });
        rows.push({ line: variant.line, outcome: changed ? "updated" : "unchanged" });
        firstRow = false;
        continue;
      }

      if (batch.mode === "update_only") {
        rows.push({
          line: variant.line,
          outcome: "skipped",
          message: "No product has this SKU yet.",
        });
        continue;
      }
      if (variant.retailPrice === undefined) {
        fail(variant.line, "Add a Retail price for this new product.");
        continue;
      }
      const clash = existingCombinations.get(combination(options, names));
      if (clash) {
        fail(
          variant.line,
          `${stored?.name ?? product.name} already has these options on SKU ${clash.sku}.`,
        );
        continue;
      }
      if (variantCount >= maxImportVariantsPerProduct) {
        fail(variant.line, `A product can have up to ${maxImportVariantsPerProduct} variants.`);
        continue;
      }
      variantCount += 1;
      existingCombinations.set(combination(options, names), {
        id: "",
        productId: "",
        sku: variant.sku,
        barcode: "",
        options,
        retailPrice: 0,
        stockQty: null,
        lowStockLevel: null,
      });
      write.variants.push({
        line: variant.line,
        id: null,
        sku: variant.sku,
        options,
        optionsChanged: true,
        changes: {
          barcode: variant.barcode ?? "",
          retailPrice: variant.retailPrice,
          stockQty: variant.stockQty ?? null,
          lowStockLevel: variant.lowStockLevel ?? null,
        },
        prices,
      });
      rows.push({ line: variant.line, outcome: "new" });
      firstRow = false;
    }

    if (write.variants.length > 0) writes.push(write);
  }

  rows.sort((a, b) => a.line - b.line);
  return { rows, writes };
}

/** The preview for one batch: what each row would do. Nothing is saved. */
export function previewImportBatch(
  businessId: string,
  userId: string,
  batch: ImportBatchInput,
): Promise<RowResult[]> {
  return withBusiness(
    businessId,
    userId,
    async (context) => (await planImportBatch(context, batch)).rows,
  );
}
