// Pure rules for importing products from a spreadsheet: matching columns to
// product fields, reading and checking each row, and grouping rows into
// products with variants. Used in the browser for the preview and on the server
// again before anything is saved (docs/specs/M1-products.md, "Import rules").
import { parseMoney } from "@/lib/money";
import type { ProductStatus } from "./schema";
import {
  generateSku,
  maxImagesPerProduct,
  maxSkuLength,
  normalizeSku,
  parseStatus,
  parseWholeNumber,
  skuKey,
} from "./rules";

export const maxImportRows = 5000;
export const maxImportColumns = 100;
export const maxImportFileBytes = 10 * 1024 * 1024;
export const maxImportVariantsPerProduct = 100;

export const importFieldKeys = [
  "name",
  "sku",
  "groupId",
  "option1Name",
  "option1Value",
  "option2Name",
  "option2Value",
  "retailPrice",
  "stockQty",
  "lowStockLevel",
  "barcode",
  "category",
  "brand",
  "description",
  "tag",
  "unit",
  "packSize",
  "minOrderQty",
  "status",
  "imageUrls",
] as const;
export type ImportFieldKey = (typeof importFieldKeys)[number];

/** Field labels shown in the mapping step, and header names matched automatically. */
export const importFields: Record<ImportFieldKey, { label: string; aliases: string[] }> = {
  name: {
    label: "Product name",
    aliases: ["product name", "name", "product", "item name", "item", "title", "product title"],
  },
  sku: {
    label: "SKU",
    aliases: ["sku", "item code", "product code", "code", "variant sku", "part number", "model"],
  },
  groupId: { label: "Group ID", aliases: ["group id", "group", "parent sku", "handle"] },
  option1Name: { label: "Option 1 name", aliases: ["option 1 name", "option1 name"] },
  option1Value: { label: "Option 1 value", aliases: ["option 1 value", "option1 value"] },
  option2Name: { label: "Option 2 name", aliases: ["option 2 name", "option2 name"] },
  option2Value: { label: "Option 2 value", aliases: ["option 2 value", "option2 value"] },
  retailPrice: {
    label: "Retail price",
    aliases: [
      "retail price",
      "price",
      "selling price",
      "unit price",
      "mrp",
      "retail",
      "price lkr",
      "price rs",
      "variant price",
    ],
  },
  stockQty: {
    label: "Stock",
    aliases: ["stock", "qty", "quantity", "stock qty", "in stock", "inventory", "on hand"],
  },
  lowStockLevel: {
    label: "Low stock level",
    aliases: ["low stock level", "low stock", "reorder level", "reorder point", "min stock"],
  },
  barcode: { label: "Barcode", aliases: ["barcode", "ean", "upc", "gtin", "variant barcode"] },
  category: { label: "Category", aliases: ["category", "categories", "product category", "type"] },
  brand: { label: "Brand", aliases: ["brand", "make", "manufacturer", "vendor"] },
  description: {
    label: "Description",
    aliases: ["description", "details", "product description", "body"],
  },
  tag: { label: "Tag", aliases: ["tag", "label", "badge"] },
  unit: { label: "Unit", aliases: ["unit", "uom", "unit of measure"] },
  packSize: { label: "Pack size", aliases: ["pack size", "pack", "pack qty", "units per pack"] },
  minOrderQty: {
    label: "Minimum order quantity",
    aliases: ["minimum order quantity", "min order qty", "moq", "minimum order", "min order"],
  },
  status: { label: "Status", aliases: ["status", "active", "visible", "published"] },
  imageUrls: {
    label: "Image URL",
    aliases: ["image url", "image urls", "image", "images", "image link", "photo", "picture"],
  },
};

/** The column header for a price list's prices; exports write it and imports match it. */
export function priceListHeader(name: string): string {
  return `Price: ${name}`;
}

/**
 * Column index (from 0) of each mapped field, and of each price list's column by
 * the list's name.
 */
export type ImportMapping = Partial<Record<ImportFieldKey, number>> & {
  lists?: Record<string, number>;
};

/**
 * Matches price list columns by header: "Price: Reseller", "Reseller price" or
 * just "Reseller". Columns already used by a field are left alone.
 */
export function autoMapLists(
  headers: string[],
  listNames: readonly string[],
  mapping: ImportMapping,
): Record<string, number> {
  const used = new Set(importFieldKeys.flatMap((key) => mapping[key] ?? []));
  // No prototype, so a list named like an object property is still a plain key.
  const lists: Record<string, number> = Object.create(null);
  for (const name of listNames) {
    const wanted = new Set([priceListHeader(name), `${name} price`, name].map(headerKey));
    const index = headers.findIndex(
      (header, position) => !used.has(position) && wanted.has(headerKey(header)),
    );
    if (index !== -1) {
      lists[name] = index;
      used.add(index);
    }
  }
  return lists;
}
/** A mapping saved by header text, so it can be reused for the next file. */
export type SavedImportMapping = Partial<Record<ImportFieldKey, string>>;

export type SheetRow = { line: number; cells: string[] };
export type Sheet = { headers: string[]; rows: SheetRow[] };

/** "Retail Price (LKR)" -> "retailpricelkr", so headers match regardless of spacing and case. */
export function headerKey(header: string): string {
  return header
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

const aliasKeys = new Map<string, ImportFieldKey>();
for (const key of importFieldKeys) {
  for (const alias of importFields[key].aliases) {
    if (!aliasKeys.has(headerKey(alias))) aliasKeys.set(headerKey(alias), key);
  }
}

/** Matches headers to fields by common names. Each column is used at most once. */
export function autoMap(headers: string[]): ImportMapping {
  const mapping: ImportMapping = {};
  headers.forEach((header, index) => {
    const key = aliasKeys.get(headerKey(header));
    if (key && mapping[key] === undefined) mapping[key] = index;
  });
  return mapping;
}

/** The saved mapping where its headers still exist, then automatic matching for the rest. */
export function restoreMapping(headers: string[], saved: SavedImportMapping | null): ImportMapping {
  const mapping: ImportMapping = {};
  const used = new Set<number>();
  if (saved) {
    for (const key of importFieldKeys) {
      const header = saved[key];
      if (typeof header !== "string") continue;
      const index = headers.findIndex(
        (item, position) => !used.has(position) && headerKey(item) === headerKey(header),
      );
      if (index !== -1) {
        mapping[key] = index;
        used.add(index);
      }
    }
  }
  for (const [key, index] of Object.entries(autoMap(headers)) as [ImportFieldKey, number][]) {
    if (mapping[key] === undefined && !used.has(index)) {
      mapping[key] = index;
      used.add(index);
    }
  }
  return mapping;
}

/** The mapping by header text, for saving with the import. */
export function saveMapping(headers: string[], mapping: ImportMapping): SavedImportMapping {
  const saved: SavedImportMapping = {};
  for (const key of importFieldKeys) {
    const index = mapping[key];
    if (index !== undefined && headers[index] !== undefined) saved[key] = headers[index];
  }
  return saved;
}

/** Problems with the mapping itself, shown before the preview. */
export function mappingProblems(headers: string[], mapping: ImportMapping): string[] {
  const problems: string[] = [];
  if (mapping.name === undefined) problems.push("Choose the column with the product name.");
  const seen = new Map<number, ImportFieldKey>();
  const listColumns = new Map<number, string>();
  for (const key of importFieldKeys) {
    const index = mapping[key];
    if (index === undefined) continue;
    if (index < 0 || index >= headers.length) {
      problems.push(`${importFields[key].label} points at a column that is not in the file.`);
      continue;
    }
    const other = seen.get(index);
    if (other) {
      problems.push(
        `${importFields[other].label} and ${importFields[key].label} use the same column.`,
      );
    }
    seen.set(index, key);
  }
  for (const [list, index] of Object.entries(mapping.lists ?? {})) {
    const label = priceListHeader(list);
    if (index < 0 || index >= headers.length) {
      problems.push(`${label} points at a column that is not in the file.`);
      continue;
    }
    const other = seen.get(index);
    if (other) problems.push(`${importFields[other].label} and ${label} use the same column.`);
    else if (listColumns.has(index)) {
      problems.push(
        `${priceListHeader(listColumns.get(index)!)} and ${label} use the same column.`,
      );
    }
    listColumns.set(index, list);
  }
  for (const n of [1, 2] as const) {
    const name = mapping[`option${n}Name`] !== undefined;
    const value = mapping[`option${n}Value`] !== undefined;
    if (name !== value)
      problems.push(`Choose both the name and the value columns for option ${n}.`);
  }
  return problems;
}

// Reading rows ---------------------------------------------------------------------

/** A value from the file. `undefined` means the cell was empty: on update it keeps the stored value. */
export type ImportProductFields = {
  description?: string;
  category?: string;
  brand?: string;
  tag?: string;
  unit?: string;
  packSize?: number;
  minOrderQty?: number;
  status?: ProductStatus;
};

export type ImportVariant = {
  line: number;
  sku: string;
  /** True when the file had no SKU and one was made from the name and options. */
  skuGenerated: boolean;
  options: Record<string, string>;
  barcode?: string;
  /** Integer cents; required for new variants, checked when saving. */
  retailPrice?: number;
  stockQty?: number;
  lowStockLevel?: number;
  /**
   * Prices by list name, for list columns with a value: cents to set, or null to
   * remove the entered price ("-" in the file). Lists left out keep their price.
   */
  listPrices?: [string, number | null][];
};

export type ImportProduct = {
  /** The first row of the product in the file. */
  line: number;
  name: string;
  optionNames: string[];
  fields: ImportProductFields;
  imageUrls: string[];
  variants: ImportVariant[];
};

export type ImportRowError = { line: number; message: string };

export type ImportCheck = {
  products: ImportProduct[];
  errors: ImportRowError[];
  /** Rows with any content. */
  rowCount: number;
  /** Rows that passed every check and are in `products`. */
  validRowCount: number;
};

type RowValues = {
  name: string;
  groupId: string;
  options: [string, string][];
  sku: string;
  fields: ImportProductFields;
  variant: Omit<ImportVariant, "line" | "sku" | "skuGenerated" | "options">;
  imageUrls: string[];
};

function cell(row: SheetRow, mapping: ImportMapping, key: ImportFieldKey): string {
  const index = mapping[key];
  if (index === undefined) return "";
  return (row.cells[index] ?? "").replace(/\s+/g, " ").trim();
}

function longText(row: SheetRow, mapping: ImportMapping, key: ImportFieldKey): string {
  const index = mapping[key];
  if (index === undefined) return "";
  return (row.cells[index] ?? "").replace(/\r\n?/g, "\n").trim();
}

function checkLength(value: string, max: number, label: string, problems: string[]) {
  if (value.length > max) problems.push(`${label} is longer than ${max} characters.`);
}

const imageSplit = /[\s,]+/;
/** Longest image cell read; anything longer is refused before parsing. */
export const maxImageCellLength = 20_000;
const ipv4Host = /^\d+(\.\d+){0,3}$/;
const localSuffixes = [".local", ".internal", ".localhost", ".lan", ".home", ".arpa"];

/**
 * Whether a link may be fetched later: https on the default port, a public-looking
 * host name, no credentials. The image fetcher still checks every address itself.
 */
export function isAllowedImageUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    !url.username &&
    !url.password &&
    host.includes(".") &&
    !host.startsWith("[") &&
    !ipv4Host.test(host) &&
    host !== "localhost" &&
    !localSuffixes.some((suffix) => host.endsWith(suffix)) &&
    url.href.length <= 2048
  );
}

/** https image links from a cell; links that cannot be used are reported. */
export function parseImageUrls(text: string): { urls: string[]; invalid: string[] } {
  const urls = new Set<string>();
  const invalid: string[] = [];
  if (text.length > maxImageCellLength) return { urls: [], invalid: [text.slice(0, 40)] };
  for (const part of text.split(imageSplit)) {
    if (!part) continue;
    let url: URL | null = null;
    try {
      url = new URL(part);
    } catch {
      url = null;
    }
    if (url && isAllowedImageUrl(url)) urls.add(url.href);
    else invalid.push(part.slice(0, 40));
    // One past the limit is enough to report "too many images".
    if (urls.size > maxImagesPerProduct || invalid.length > 0) break;
  }
  return { urls: [...urls], invalid };
}

/** Option names that would clash with JavaScript object internals. */
const reservedOptionNames = new Set(["__proto__", "constructor", "prototype"]);

function readRow(
  row: SheetRow,
  mapping: ImportMapping,
): { values?: RowValues; problems: string[] } {
  const problems: string[] = [];
  const name = cell(row, mapping, "name");
  const rawSku = cell(row, mapping, "sku");
  if (!name) problems.push("Enter a product name.");
  checkLength(name, 200, "The product name", problems);

  const options: [string, string][] = [];
  for (const n of [1, 2] as const) {
    const optionName = cell(row, mapping, `option${n}Name`);
    const optionValue = cell(row, mapping, `option${n}Value`);
    if (!optionName && !optionValue) continue;
    if (!optionName) problems.push(`Add the name of option ${n}, such as Size.`);
    else if (reservedOptionNames.has(optionName.toLowerCase())) {
      problems.push(`Use another name for option ${n}.`);
    } else if (!optionValue) problems.push(`Add a value for ${optionName}.`);
    else {
      checkLength(optionName, 30, `The name of option ${n}`, problems);
      checkLength(optionValue, 50, `The value of ${optionName}`, problems);
      options.push([optionName, optionValue]);
    }
  }
  if (options.length === 2 && options[0]![0].toLowerCase() === options[1]![0].toLowerCase()) {
    problems.push("Options 1 and 2 have the same name.");
  }

  const sku = normalizeSku(rawSku);
  checkLength(sku, maxSkuLength, "The SKU", problems);

  const variant: RowValues["variant"] = {};
  const priceText = cell(row, mapping, "retailPrice");
  if (priceText) {
    const price = parseMoney(priceText);
    if (price === null) problems.push("Enter the Retail price as a number, such as 1250.50.");
    else variant.retailPrice = price;
  }
  for (const [key, label] of [
    ["stockQty", "Stock"],
    ["lowStockLevel", "Low stock level"],
  ] as const) {
    const text = cell(row, mapping, key);
    if (!text) continue;
    const value = parseWholeNumber(text);
    if (value === null) continue;
    if (Number.isNaN(value) || value > 100_000_000) {
      problems.push(`${label} must be a whole number of 0 or more.`);
    } else variant[key] = value;
  }
  for (const [list, index] of Object.entries(mapping.lists ?? {})) {
    const text = (row.cells[index] ?? "").trim();
    if (!text) continue;
    const price = text === "-" ? null : parseMoney(text);
    if (price === null && text !== "-") {
      problems.push(`Enter the ${list} price as a number, such as 1250.50, or "-" to remove it.`);
    } else (variant.listPrices ??= []).push([list, price]);
  }
  const barcode = cell(row, mapping, "barcode");
  if (barcode) {
    checkLength(barcode, 64, "The barcode", problems);
    variant.barcode = barcode;
  }

  const fields: ImportProductFields = {};
  const texts = [
    ["category", 80, "The category"],
    ["brand", 80, "The brand"],
    ["tag", 40, "The tag"],
    ["unit", 20, "The unit"],
  ] as const;
  for (const [key, max, label] of texts) {
    const value = cell(row, mapping, key);
    if (!value) continue;
    checkLength(value, max, label, problems);
    fields[key] = value;
  }
  const description = longText(row, mapping, "description");
  if (description) {
    checkLength(description, 5000, "The description", problems);
    fields.description = description;
  }
  for (const [key, label] of [
    ["packSize", "Pack size"],
    ["minOrderQty", "Minimum order quantity"],
  ] as const) {
    const text = cell(row, mapping, key);
    if (!text) continue;
    const value = parseWholeNumber(text);
    if (value === null) continue;
    if (Number.isNaN(value) || value < 1 || value > 100_000) {
      problems.push(`${label} must be a whole number of 1 or more.`);
    } else fields[key] = value;
  }
  const statusText = cell(row, mapping, "status");
  if (statusText) {
    const status = parseStatus(statusText);
    if (status === undefined) problems.push("Status must be active or hidden.");
    else if (status) fields.status = status;
  }

  const images = parseImageUrls(cell(row, mapping, "imageUrls"));
  if (images.invalid.length > 0) {
    problems.push("Image links must be full https:// web addresses, one per image.");
  }

  if (problems.length > 0) return { problems };
  return {
    problems,
    values: {
      name,
      groupId: cell(row, mapping, "groupId"),
      options,
      sku,
      fields,
      variant,
      imageUrls: images.urls,
    },
  };
}

function hasContent(row: SheetRow): boolean {
  return row.cells.some((value) => value.trim() !== "");
}

/**
 * Checks every row and groups them into products. Rows with options and the same
 * product name (or Group ID) become variants of one product; a row without options
 * is a product of its own. Rows with problems are left out and explained.
 */
export function checkImport(sheet: Sheet, mapping: ImportMapping): ImportCheck {
  const errors: ImportRowError[] = [];
  const products: ImportProduct[] = [];
  const groups = new Map<string, ImportProduct>();
  const skus = new Map<string, { line: number; generated: boolean }>();
  let rowCount = 0;
  let validRowCount = 0;

  for (const row of sheet.rows) {
    if (!hasContent(row)) continue;
    rowCount += 1;
    if (rowCount > maxImportRows) {
      errors.push({
        line: row.line,
        message: `Import up to ${maxImportRows} rows at a time. This row and the rows after it were not checked.`,
      });
      break;
    }
    const { values, problems } = readRow(row, mapping);
    if (!values) {
      errors.push({ line: row.line, message: problems.join(" ") });
      continue;
    }

    const optionNames = values.options.map(([optionName]) => optionName);
    const options = Object.fromEntries(values.options);
    const groupKey =
      values.options.length === 0
        ? null
        : values.groupId
          ? `g:${values.groupId.toLowerCase()}`
          : `n:${values.name.toLowerCase()}`;
    const group = groupKey ? groups.get(groupKey) : undefined;
    const generated = values.sku === "";
    const sku = generated
      ? generateSku(
          group?.name ?? values.name,
          values.options.map(([, value]) => value),
        )
      : values.sku;
    const key = skuKey(sku);
    const earlier = skus.get(key);
    if (earlier) {
      errors.push({
        line: row.line,
        message:
          generated || earlier.generated
            ? `Row ${earlier.line} makes the same SKU (${sku}). Add a SKU to this row.`
            : `SKU ${sku} is already used on row ${earlier.line}.`,
      });
      continue;
    }

    const variant: ImportVariant = {
      line: row.line,
      sku,
      skuGenerated: generated,
      options,
      ...values.variant,
    };

    if (group) {
      const sameNames =
        group.optionNames.length === optionNames.length &&
        group.optionNames.every(
          (item, index) => item.toLowerCase() === optionNames[index]!.toLowerCase(),
        );
      if (!sameNames) {
        errors.push({
          line: row.line,
          message: `Use the same options as row ${group.line} (${group.optionNames.join(", ")}).`,
        });
        continue;
      }
      const combination = values.options.map(([, value]) => value.toLowerCase()).join("\u0000");
      const clash = group.variants.find(
        (item) =>
          group.optionNames.map((name) => item.options[name]!.toLowerCase()).join("\u0000") ===
          combination,
      );
      if (clash) {
        errors.push({
          line: row.line,
          message: `Row ${clash.line} already has these option values for ${group.name}.`,
        });
        continue;
      }
      if (group.variants.length >= maxImportVariantsPerProduct) {
        errors.push({
          line: row.line,
          message: `A product can have up to ${maxImportVariantsPerProduct} variants.`,
        });
        continue;
      }
      const images = [...group.imageUrls];
      for (const url of values.imageUrls) if (!images.includes(url)) images.push(url);
      if (images.length > maxImagesPerProduct) {
        errors.push({
          line: row.line,
          message: `A product can have up to ${maxImagesPerProduct} images.`,
        });
        continue;
      }
      // Use the group's own option names so every variant has the same keys.
      variant.options = Object.fromEntries(
        group.optionNames.map((item, index) => [item, values.options[index]![1]]),
      );
      group.imageUrls = images;
      for (const [field, value] of Object.entries(values.fields)) {
        const fieldKey = field as keyof ImportProductFields;
        if (group.fields[fieldKey] === undefined) {
          (group.fields as Record<string, unknown>)[fieldKey] = value;
        }
      }
      group.variants.push(variant);
    } else {
      if (values.imageUrls.length > maxImagesPerProduct) {
        errors.push({
          line: row.line,
          message: `A product can have up to ${maxImagesPerProduct} images.`,
        });
        continue;
      }
      const product: ImportProduct = {
        line: row.line,
        name: values.name,
        optionNames,
        fields: values.fields,
        imageUrls: values.imageUrls,
        variants: [variant],
      };
      products.push(product);
      if (groupKey) groups.set(groupKey, product);
    }
    skus.set(key, { line: row.line, generated });
    validRowCount += 1;
  }

  return { products, errors, rowCount, validRowCount };
}

// Error report -----------------------------------------------------------------------

/**
 * A quoted CSV cell. Text that a spreadsheet could read as a formula (starting
 * with = + - @, a tab or a return, also after spaces or as full-width
 * characters) gets a leading apostrophe so it stays text.
 */
export function csvCell(value: string): string {
  let text = value;
  const start = text.trimStart();
  const risky =
    /^[=+@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(start) || /^-(?!\d+(\.\d+)?$)/.test(start);
  if (risky || /^[\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** CSV of the rows with problems: the original columns, then Row and Error. */
export function errorReportCsv(sheet: Sheet, errors: ImportRowError[]): string {
  const byLine = new Map<number, string[]>();
  for (const error of errors) {
    byLine.set(error.line, [...(byLine.get(error.line) ?? []), error.message]);
  }
  const lines = [[...sheet.headers, "Row", "Error"].map(csvCell).join(",")];
  for (const row of sheet.rows) {
    const messages = byLine.get(row.line);
    if (!messages) continue;
    const cells = sheet.headers.map((_, index) => row.cells[index] ?? "");
    lines.push([...cells, String(row.line), messages.join(" ")].map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// Batches for the server -------------------------------------------------------------

export type ImportBatchProduct = Omit<ImportProduct, "variants"> & {
  variants: (Omit<ImportVariant, "options"> & { options: [string, string][] })[];
};

/**
 * Splits checked products into batches of at most `rows` variants, never splitting a
 * product. Options travel as [name, value] pairs in the product's option order.
 */
export function importBatches(checked: ImportProduct[], rows = 250): ImportBatchProduct[][] {
  const batches: ImportBatchProduct[][] = [];
  let current: ImportBatchProduct[] = [];
  let size = 0;
  for (const product of checked) {
    const item: ImportBatchProduct = {
      ...product,
      variants: product.variants.map((variant) => ({
        ...variant,
        options: product.optionNames.map((name) => [
          name,
          Object.hasOwn(variant.options, name) ? variant.options[name]! : "",
        ]),
      })),
    };
    if (size + item.variants.length > rows && current.length > 0) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += item.variants.length;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
