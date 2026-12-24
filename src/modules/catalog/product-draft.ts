import { formatMoney, parseMoney } from "@/lib/money";
import type { EditableProduct } from "./products";
import { parseWholeNumber } from "./rules";
import type { ProductStatus } from "./schema";

// The product form as text while a person types, and what happens to it when the
// product changed meanwhile: the differences to show, and the person's edits on top
// of the newest version (decision 0029). Pure, so it runs in the browser.

export type VariantDraft = {
  key: string;
  /** The saved variant's id; absent until a new variant is saved. */
  id?: string;
  sku: string;
  barcode: string;
  /** Option values, in the order of the option names. */
  values: string[];
  price: string;
  /** Entered prices as typed, by price list id. Empty means the list's rule. */
  prices: Record<string, string>;
  stock: string;
  low: string;
};

export type ProductDraft = {
  name: string;
  description: string;
  categoryId: string;
  brand: string;
  tag: string;
  unit: string;
  packSize: string;
  minOrderQty: string;
  status: ProductStatus;
  featured: boolean;
  optionNames: string[];
  variants: VariantDraft[];
};

let nextKey = 1;

export function emptyVariant(optionCount = 0): VariantDraft {
  return {
    key: `new-${nextKey++}`,
    sku: "",
    barcode: "",
    values: Array.from({ length: optionCount }, () => ""),
    price: "",
    prices: {},
    stock: "",
    low: "",
  };
}

const moneyText = (cents: number) => formatMoney(cents).replace(/^Rs /, "").replace(/,/g, "");
const countText = (value: number | null) => (value === null ? "" : String(value));

/** The form for a stored product, or an empty one. */
export function draftOf(product: EditableProduct | null): ProductDraft {
  return {
    name: product?.name ?? "",
    description: product?.description ?? "",
    categoryId: product?.categoryId ?? "",
    brand: product?.brand ?? "",
    tag: product?.tag ?? "",
    unit: product?.unit ?? "piece",
    packSize: String(product?.packSize ?? 1),
    minOrderQty: String(product?.minOrderQty ?? 1),
    status: product?.status ?? "active",
    featured: product?.featured ?? false,
    optionNames: product?.optionNames ?? [],
    variants: product?.variants.map((variant) => ({
      key: variant.id,
      id: variant.id,
      sku: variant.sku,
      barcode: variant.barcode,
      values: product.optionNames.map((option) => variant.options[option] ?? ""),
      price: moneyText(variant.retailPrice),
      prices: Object.fromEntries(
        Object.entries(variant.prices).map(([listId, cents]) => [listId, moneyText(cents)]),
      ),
      stock: countText(variant.stockQty),
      low: countText(variant.lowStockLevel),
    })) ?? [{ ...emptyVariant(), key: "first" }],
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Entered prices without the empty ones, which mean the same as none, in id order. */
const filledPrices = (prices: Record<string, string>) =>
  Object.entries(prices)
    .filter(([, text]) => text.trim() !== "")
    .sort(([a], [b]) => (a < b ? -1 : 1));

const sameVariant = (a: VariantDraft, b: VariantDraft) =>
  same(
    [a.id, a.sku, a.barcode, a.values, a.price, a.stock, a.low, filledPrices(a.prices)],
    [b.id, b.sku, b.barcode, b.values, b.price, b.stock, b.low, filledPrices(b.prices)],
  );

/** Whether two forms show the same thing, so there is nothing to lose. */
export function sameDraft(a: ProductDraft, b: ProductDraft): boolean {
  const fields = Object.keys(a) as (keyof ProductDraft)[];
  return (
    fields.every((field) => field === "variants" || same(a[field], b[field])) &&
    a.variants.length === b.variants.length &&
    a.variants.every((variant, index) => sameVariant(variant, b.variants[index]!))
  );
}

/** Names for ids, to put changes into words. */
export type Names = { categories: Record<string, string>; priceLists: Record<string, string> };

// Values in words. Text that is not a valid amount is shown as it is.

const longest = 200;
function shown(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "") return "empty";
  return trimmed.length > longest ? `${trimmed.slice(0, longest).trimEnd()}…` : trimmed;
}
function shownMoney(text: string): string {
  const cents = parseMoney(text);
  return cents === null ? shown(text) : formatMoney(cents);
}
function shownCount(text: string): string {
  const value = parseWholeNumber(text);
  return value === null || Number.isNaN(value) ? shown(text) : String(value);
}
const shownCategory = (id: string, names: Names) =>
  id === "" ? "no category" : (names.categories[id] ?? "a deleted category");
const shownStatus = (status: ProductStatus) => (status === "active" ? "Active" : "Hidden");
const shownOptions = (options: string[]) => (options.length === 0 ? "none" : options.join(", "));
const listName = (id: string, names: Names) => names.priceLists[id] ?? "Deleted price list";
const shownListPrice = (text: string) =>
  text.trim() === "" ? "the list's rule" : shownMoney(text);

/** A variant in words, such as "size S, colour Black"; empty without options. */
function variantName(optionNames: string[], variant: VariantDraft): string {
  return optionNames
    .map((option, index) => [option.trim().toLowerCase(), (variant.values[index] ?? "").trim()])
    .filter(([, value]) => value)
    .map((pair) => pair.join(" "))
    .join(", ");
}
const named = (name: string, fallback: string) => name || fallback;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type TextField = "name" | "description" | "brand" | "tag" | "unit" | "packSize" | "minOrderQty";
const productFields: [TextField, string, (text: string) => string][] = [
  ["name", "Name", shown],
  ["description", "Description", shown],
  ["brand", "Brand", shown],
  ["unit", "Unit", shown],
  ["tag", "Tag", shown],
  ["packSize", "Pack size", shownCount],
  ["minOrderQty", "Minimum order", shownCount],
];
type VariantField = "sku" | "barcode" | "price" | "stock" | "low";
const variantFields: [VariantField, string, (text: string) => string][] = [
  ["sku", "SKU", shown],
  ["barcode", "Barcode", shown],
  ["price", "Retail price", shownMoney],
  ["stock", "Stock", shownCount],
  ["low", "Low stock at", shownCount],
];

/** What is different in `after`, one short sentence each, for the person to read. */
export function describeChanges(before: ProductDraft, after: ProductDraft, names: Names): string[] {
  const changes: string[] = [];
  const add = (label: string, from: string, to: string) =>
    changes.push(`${label}: ${from} is now ${to}`);
  for (const [field, label, words] of productFields) {
    if (before[field] !== after[field]) add(label, words(before[field]), words(after[field]));
  }
  if (before.categoryId !== after.categoryId) {
    add(
      "Category",
      shownCategory(before.categoryId, names),
      shownCategory(after.categoryId, names),
    );
  }
  if (before.status !== after.status) {
    add("Status", shownStatus(before.status), shownStatus(after.status));
  }
  if (before.featured !== after.featured) {
    changes.push(after.featured ? "Now featured" : "No longer featured");
  }
  if (!same(before.optionNames, after.optionNames)) {
    add("Options", shownOptions(before.optionNames), shownOptions(after.optionNames));
  }
  const old = new Map(before.variants.map((variant) => [variant.id, variant]));
  for (const variant of after.variants) {
    const name = variantName(after.optionNames, variant);
    const was = old.get(variant.id);
    old.delete(variant.id);
    if (!was) {
      changes.push(`${capital(named(name, variant.sku))} was added`);
      continue;
    }
    const about = (label: string) => (name ? `${label}, ${name}` : label);
    if (same(before.optionNames, after.optionNames) && !same(was.values, variant.values)) {
      changes.push(
        `${capital(named(variantName(before.optionNames, was), was.sku))} is now ${named(name, variant.sku)}`,
      );
    }
    for (const [field, label, words] of variantFields) {
      if (was[field] !== variant[field])
        add(about(label), words(was[field]), words(variant[field]));
    }
    for (const listId of new Set([...Object.keys(was.prices), ...Object.keys(variant.prices)])) {
      const [from, to] = [was.prices[listId] ?? "", variant.prices[listId] ?? ""];
      if (from !== to) {
        add(about(`${listName(listId, names)} price`), shownListPrice(from), shownListPrice(to));
      }
    }
  }
  for (const gone of old.values()) {
    changes.push(`${capital(named(variantName(before.optionNames, gone), gone.sku))} was removed`);
  }
  if (changes.length === 0) changes.push("The order of the variants");
  return changes;
}

export type MergedDraft = {
  draft: ProductDraft;
  /** By field ("name", or "{variant key}.price"): what the newest version has instead. */
  notes: Record<string, string>;
  /** The fields that have a note, in words. */
  marked: string[];
  /** Things to know that belong to no single field. */
  remarks: string[];
};

/**
 * The newest version with the person's edits on top. A field they did not touch
 * takes the newest value. A field they changed keeps what they typed, with a note
 * when the newest version changed it too.
 */
export function mergeDrafts(
  base: ProductDraft,
  mine: ProductDraft,
  latest: ProductDraft,
  names: Names,
): MergedDraft {
  const notes: Record<string, string> = {};
  const marked: string[] = [];
  const remarks: string[] = [];
  const note = (path: string, label: string, now: string) => {
    notes[path] = `Also changed to ${now}`;
    marked.push(label);
  };

  /** One field; `was` and `now` are undefined when that version has no such field. */
  function pick(
    path: string,
    label: string,
    was: string | undefined,
    typed: string,
    now: string | undefined,
    words: (text: string) => string = shown,
  ): string {
    if (typed === was) return now ?? typed;
    // "1,100" and "1100.00" are the same amount; long texts may differ past the cut.
    const alike =
      words === shown ? now?.trim() === typed.trim() : words(now ?? "") === words(typed);
    if (now !== undefined && now !== was && !alike) {
      note(path, label, words(now));
    }
    return typed;
  }

  const texts = Object.fromEntries(
    productFields.map(([field, label, words]) => [
      field,
      pick(field, label, base[field], mine[field], latest[field], words),
    ]),
  ) as Record<TextField, string>;
  const categoryId = pick(
    "categoryId",
    "Category",
    base.categoryId,
    mine.categoryId,
    latest.categoryId,
    (id) => shownCategory(id, names),
  );
  // Two different changes of a two-way choice always agree, so they need no note.
  const status = mine.status === base.status ? latest.status : mine.status;
  const featured = mine.featured === base.featured ? latest.featured : mine.featured;

  const { optionNames, variants } = mergeVariants();
  return {
    draft: {
      ...texts,
      categoryId,
      status,
      featured,
      optionNames,
      variants,
    },
    notes,
    marked,
    remarks,
  };

  function mergeVariants(): { optionNames: string[]; variants: VariantDraft[] } {
    const latestIds = new Set(latest.variants.map((variant) => variant.id));
    const baseById = new Map(base.variants.map((variant) => [variant.id, variant]));
    const variantsMoved =
      !same(base.optionNames, latest.optionNames) ||
      base.variants.some((variant) => !latestIds.has(variant.id)) ||
      latest.variants.some((variant) => !baseById.has(variant.id));

    // Turning options off keeps one variant. Doing that to sizes the person has not
    // seen would delete them, so the options stay and the person decides again.
    const turnedOff = base.optionNames.length > 0 && mine.optionNames.length === 0;
    if (turnedOff && variantsMoved && latest.optionNames.length > 0) {
      remarks.push(
        "The options are ticked again, because the variants changed. Untick them if you still want one variant.",
      );
    }
    const keepLatestOptions = turnedOff && variantsMoved && latest.optionNames.length > 0;

    // Variants of the person that stay, and the stored one each belongs to.
    const label = (draft: ProductDraft, variant: VariantDraft) =>
      named(variantName(draft.optionNames, variant), variant.sku || "a variant");
    const optionKey = (draft: ProductDraft, variant: VariantDraft) =>
      draft.optionNames.length === 0 ||
      draft.optionNames.some((_, index) => !(variant.values[index] ?? "").trim())
        ? null
        : draft.optionNames
            .map((name, index) => [name, variant.values[index] ?? ""])
            .map((pair) => pair.map((part) => part.trim().toLowerCase()).join("\u0000"))
            .sort()
            .join("\u0001");
    const added = new Map(
      latest.variants
        .filter((variant) => !baseById.has(variant.id))
        .map((variant) => [optionKey(latest, variant), variant]),
    );
    added.delete(null);
    const pairs = new Map<string, VariantDraft>();
    const extras: VariantDraft[] = [];
    const single =
      mine.optionNames.length === 0 &&
      latest.optionNames.length === 0 &&
      mine.variants.length === 1 &&
      latest.variants.length === 1;
    for (const variant of mine.variants) {
      if (single) {
        pairs.set(latest.variants[0]!.id!, variant);
      } else if (variant.id && latestIds.has(variant.id)) {
        pairs.set(variant.id, variant);
      } else if (variant.id) {
        // Removed in the newest version: gone too, unless the person worked on it.
        const was = baseById.get(variant.id);
        const seen = was && turnedOff ? { ...was, values: [] } : was;
        if (seen && !sameVariant(seen, variant)) {
          const { id, ...rest } = variant;
          void id;
          extras.push(rest);
          remarks.push(
            `${capital(label(mine, variant))} was removed, but you changed it. Saving adds it again.`,
          );
        }
      } else {
        // The same new variant in both: usually their own save whose answer was lost.
        const key = optionKey(mine, variant);
        const twin = key === null ? undefined : added.get(key);
        if (twin && !pairs.has(twin.id!)) pairs.set(twin.id!, variant);
        else extras.push(variant);
      }
    }

    // The option names to show.
    let optionNames: string[];
    if (keepLatestOptions || same(mine.optionNames, base.optionNames)) {
      optionNames = latest.optionNames;
      if (optionNames.length === 0 && extras.length > 0) {
        optionNames = mine.optionNames;
        note("optionNames", "Options", shownOptions(latest.optionNames));
      }
    } else if (
      mine.optionNames.length === base.optionNames.length &&
      latest.optionNames.length === base.optionNames.length
    ) {
      optionNames = mine.optionNames.map((name, index) =>
        pick(
          `optionNames.${index}`,
          `Option ${index + 1}`,
          base.optionNames[index],
          name,
          latest.optionNames[index],
        ),
      );
    } else {
      optionNames = mine.optionNames;
      if (
        !same(latest.optionNames, base.optionNames) &&
        !same(latest.optionNames, mine.optionNames)
      ) {
        note("optionNames", "Options", shownOptions(latest.optionNames));
      }
    }

    /** A variant's value for the option at `index`: by place, or by name after one was added or removed. */
    const plain = (name: string) => name.trim().toLowerCase();
    const valueAt = (draft: ProductDraft, variant: VariantDraft | undefined, index: number) => {
      const place =
        draft.optionNames.length === optionNames.length
          ? index
          : draft.optionNames.map(plain).indexOf(plain(optionNames[index]!));
      return place < 0 ? undefined : variant?.values[place];
    };

    const merged = latest.variants.flatMap((now): VariantDraft[] => {
      const was = baseById.get(now.id);
      const typed = pairs.get(now.id!);
      if (!typed) {
        if (was && !keepLatestOptions) {
          // The person removed it.
          if (!sameVariant(was, now)) {
            remarks.push(
              `You removed ${label(latest, now)}, which changed since you opened this. Saving deletes it.`,
            );
          }
          return [];
        }
        return [{ ...now, values: optionNames.map((_, i) => valueAt(latest, now, i) ?? "") }];
      }
      const path = (field: string) => `${typed.key}.${field}`;
      const about = (text: string) =>
        latest.optionNames.length > 0 ? `${text}, ${label(latest, now)}` : text;
      const fields = Object.fromEntries(
        variantFields.map(([name, text, words]) => [
          name,
          pick(path(name), about(text), was?.[name], typed[name], now[name], words),
        ]),
      ) as Record<VariantField, string>;
      const lists = new Set([...Object.keys(typed.prices), ...Object.keys(now.prices)]);
      return [
        {
          key: typed.key,
          id: now.id,
          ...fields,
          values: optionNames.map((_, index) => {
            const mineValue = valueAt(mine, typed, index);
            const nowValue = valueAt(latest, now, index);
            // Matched to a stored variant by its options, so those are the same.
            const matched = !typed.id && nowValue !== undefined;
            return mineValue === undefined || matched
              ? (nowValue ?? "")
              : pick(
                  path(`option${index}`),
                  about(optionNames[index]!),
                  valueAt(base, was, index),
                  mineValue,
                  nowValue,
                );
          }),
          prices: Object.fromEntries(
            [...lists].map((listId) => [
              listId,
              pick(
                path(`prices.${listId}`),
                about(`${listName(listId, names)} price`),
                was ? (was.prices[listId] ?? "") : undefined,
                typed.prices[listId] ?? "",
                now.prices[listId] ?? "",
                shownListPrice,
              ),
            ]),
          ),
        },
      ];
    });
    for (const extra of extras) {
      merged.push({ ...extra, values: optionNames.map((_, i) => valueAt(mine, extra, i) ?? "") });
    }

    // Typed values of an option that no longer exists have no field to stay in.
    mine.optionNames.forEach((name, index) => {
      if (
        optionNames.length === mine.optionNames.length ||
        optionNames.map(plain).includes(plain(name))
      ) {
        return;
      }
      const typed = mine.variants
        .filter((variant) => variant.values[index] !== baseById.get(variant.id)?.values[index])
        .flatMap((variant) => (variant.values[index]?.trim() ? [variant.values[index]] : []));
      if (typed.length > 0) {
        remarks.push(`The option ${name} was removed, so this was not kept: ${typed.join(", ")}.`);
      }
    });
    return { optionNames, variants: merged };
  }
}

/** A number typed in a field: null when empty, NaN when not a whole number. */
const required = (text: string) => parseWholeNumber(text) ?? Number.NaN;
const amount = (text: string) => parseMoney(text) ?? Number.NaN;

/** What the form sends to be checked and saved; only current price lists are included. */
export function valuesOf(draft: ProductDraft, priceListIds: readonly string[]) {
  const optionNames = draft.optionNames.map((option) => option.trim());
  return {
    name: draft.name,
    description: draft.description,
    categoryId: draft.categoryId || null,
    brand: draft.brand,
    tag: draft.tag,
    unit: draft.unit,
    packSize: required(draft.packSize),
    minOrderQty: required(draft.minOrderQty),
    status: draft.status,
    featured: draft.featured,
    optionNames,
    variants: draft.variants.map((variant) => ({
      ...(variant.id ? { id: variant.id } : {}),
      sku: variant.sku,
      barcode: variant.barcode,
      options: Object.fromEntries(
        optionNames.map((option, i) => [option, (variant.values[i] ?? "").trim()]),
      ),
      retailPrice: amount(variant.price),
      stockQty: parseWholeNumber(variant.stock),
      lowStockLevel: parseWholeNumber(variant.low),
      prices: Object.fromEntries(
        priceListIds.flatMap((listId) => {
          const text = (variant.prices[listId] ?? "").trim();
          return text === "" ? [] : [[listId, amount(text)]];
        }),
      ),
    })),
  };
}
