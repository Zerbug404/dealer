import { emptyVariant, type VariantDraft } from "./product-draft";
import { maxVariantsPerProduct } from "./validation";

// The product form's variants as options with values: "Size: S, M" and "Colour: Red"
// make S / Red and M / Red. What is stored stays one variant per combination, so a
// combination can also be left out. Pure, so it runs in the browser.

const plain = (value: string | undefined) => (value ?? "").trim().toLowerCase();
const combinationKey = (values: string[]) => values.map(plain).join("\u0000");

/** The values of the option at `index`, once each, in the order of the variants. */
export function optionValues(variants: VariantDraft[], index: number): string[] {
  const found = new Map<string, string>();
  for (const { values } of variants) {
    const key = plain(values[index]);
    if (key && !found.has(key)) found.set(key, values[index]!.trim());
  }
  return [...found.values()];
}

/**
 * The values in a typed or pasted list. Every comma splits, since "36,38,40" is a common
 * list; a value that needs one, such as "1,000 ml", gets it by correcting the value.
 */
export function splitValues(text: string): string[] {
  return text
    .split(/[,;\n\t]/)
    .map((value) => value.trim())
    .filter(Boolean);
}

/** The variants grouped by the first option, then the second; those without a value last. */
function inOrder(variants: VariantDraft[], order: string[][]): VariantDraft[] {
  const places = order.map((values) => new Map(values.map((value, at) => [plain(value), at])));
  const place = (variant: VariantDraft, index: number) =>
    places[index]!.get(plain(variant.values[index])) ?? Infinity;
  return [...variants].sort((a, b) => {
    for (const index of order.keys()) {
      const [first, second] = [place(a, index), place(b, index)];
      if (first !== second) return first < second ? -1 : 1;
    }
    return 0;
  });
}

const valueLists = (variants: VariantDraft[], optionCount: number) =>
  Array.from({ length: optionCount }, (_, index) => optionValues(variants, index));

/** The price every variant has, to start new ones with; empty when they differ. */
function sharedPrice(variants: VariantDraft[]): string {
  const price = variants[0]?.price ?? "";
  return variants.every((variant) => variant.price.trim() === price.trim()) ? price : "";
}

const newVariant = (values: string[], price: string): VariantDraft => ({
  ...emptyVariant(),
  values,
  price,
});

/**
 * Adds a value to the option at `index`, with a variant for each value of the other
 * option. The first value goes to the variants that are there, so nothing typed is lost.
 */
export function addValue(
  variants: VariantDraft[],
  index: number,
  value: string,
): { variants: VariantDraft[]; problem?: string; duplicate?: boolean } {
  const optionCount = variants[0]!.values.length;
  const lists = valueLists(variants, optionCount);
  if (lists[index]!.some((item) => plain(item) === plain(value))) {
    return { variants, problem: `${value} is already there.`, duplicate: true };
  }
  if (lists[index]!.length === 0) return { variants: setValue(variants, index, "", value) };
  const added = combinations(lists.map((list, i) => (i === index ? [value] : list)));
  if (variants.length + added.length > maxVariantsPerProduct) {
    return {
      variants,
      problem: `${value} was not added. A product can have up to ${maxVariantsPerProduct} combinations.`,
    };
  }
  lists[index]!.push(value);
  const price = sharedPrice(variants);
  return {
    variants: inOrder([...variants, ...added.map((values) => newVariant(values, price))], lists),
  };
}

/** Every combination of the values; an option without values counts as one empty value. */
function combinations(lists: string[][]): string[][] {
  return lists.reduce<string[][]>(
    (rows, list) => rows.flatMap((row) => (list[0] ? list : [""]).map((value) => [...row, value])),
    [[]],
  );
}

function setValue(variants: VariantDraft[], index: number, from: string, to: string) {
  return variants.map((variant) =>
    plain(variant.values[index]) === plain(from)
      ? { ...variant, values: variant.values.map((value, i) => (i === index ? to : value)) }
      : variant,
  );
}

/** Corrects a value everywhere; its variants keep their SKU, price and stock. */
export function renameValue(
  variants: VariantDraft[],
  index: number,
  from: string,
  to: string,
): { variants: VariantDraft[]; problem?: string } {
  const taken = optionValues(variants, index).some(
    (value) => plain(value) === plain(to) && plain(value) !== plain(from),
  );
  if (taken) return { variants, problem: `${to} is already there.` };
  return { variants: setValue(variants, index, from, to) };
}

/** Removes a value with its variants. The last value only empties, since a variant must stay. */
export function removeValue(
  variants: VariantDraft[],
  index: number,
  value: string,
): VariantDraft[] {
  const left = variants.filter((variant) => plain(variant.values[index]) !== plain(value));
  return left.length > 0 ? left : setValue(variants, index, value, "");
}

/** The variants without the option at `index`: the first of those that become the same stays. */
export function removeOptionValues(variants: VariantDraft[], index: number): VariantDraft[] {
  const seen = new Set<string>();
  return variants
    .map((variant) => ({ ...variant, values: variant.values.filter((_, i) => i !== index) }))
    .filter(({ values }) => {
      const key = combinationKey(values);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Combinations of the values in use that have no variant. */
function leftOut(variants: VariantDraft[]): string[][] {
  const lists = valueLists(variants, variants[0]?.values.length ?? 0);
  // While an option has no value yet there is nothing to combine.
  if (lists.some((list) => list.length === 0)) return [];
  const used = new Set(variants.map((variant) => combinationKey(variant.values)));
  return combinations(lists).filter((values) => !used.has(combinationKey(values)));
}

export const leftOutCount = (variants: VariantDraft[]) => leftOut(variants).length;

/** Adds a variant for every combination that has none, as far as they fit. */
export function addLeftOut(variants: VariantDraft[]): VariantDraft[] {
  const lists = valueLists(variants, variants[0]?.values.length ?? 0);
  const price = sharedPrice(variants);
  const added = leftOut(variants)
    .slice(0, maxVariantsPerProduct - variants.length)
    .map((values) => newVariant(values, price));
  return inOrder([...variants, ...added], lists);
}
