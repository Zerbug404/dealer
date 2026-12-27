// The unit a product is sold by, in words (client-safe). A price, a quantity, the stock, the
// minimum order and the pack size all count this unit (decision 0034).

/** Units the product form and the import suggest. Any other word still works. */
export const commonUnits = [
  "piece",
  "pack",
  "box",
  "case",
  "carton",
  "dozen",
  "set",
  "kg",
  "litre",
  "metre",
] as const;

/** Short forms of "piece" that files often use. */
const shortPieces = new Set(["pc", "pcs", "nos"]);

/** Units that already hold several things, so "Pack of 12" would read wrongly. */
const containers = new Set(["pack", "packet", "box", "case", "carton", "crate", "bundle", "dozen"]);

const unchanging = new Set(["kg", "g", "l", "ml", "m", "cm", "mm", "ft", "lb", "dozen"]);

const lowerCased = new Set<string>([...commonUnits, ...containers, ...shortPieces, ...unchanging]);

/** The unit as it reads after a price: "Box " is "box"; a seller's own word stays as typed. */
export function unitName(unit: string): string {
  const word = unit.replace(/\s+/g, " ").trim() || "piece";
  return lowerCased.has(word.toLowerCase()) ? word.toLowerCase() : word;
}

/** The unit after a count: "piece" for 1, "pieces" for 10, "boxes", "500 g packs", "kg". */
export function pluralUnit(unit: string, count: number): string {
  const word = unitName(unit);
  const last = word.split(" ").at(-1)!.toLowerCase();
  if (count === 1 || last.endsWith("s") || unchanging.has(last)) return word;
  return /(x|ch|sh)$/.test(last) ? `${word}es` : `${word}s`;
}

/** "10 pieces", "1 box". */
export function countUnits(count: number, unit: string): string {
  return `${count.toLocaleString("en-US")} ${pluralUnit(unit, count)}`;
}

/** A quantity on an order or bill. One saved before units were kept has only its number. */
export function savedQuantity(quantity: number, unit: string | null): string {
  return unit === null ? quantity.toLocaleString("en-US") : countUnits(quantity, unit);
}

/** Whether the unit is itself a pack, box, case or carton. */
export function isContainer(unit: string): boolean {
  return containers.has(
    unitName(unit)
      .split(" ")
      .at(-1)!
      .toLowerCase()
      .replace(/(?<=x)es$|s$/, ""),
  );
}

/** The common word to offer for a short form ("pcs" is "piece"), or null. */
export function suggestedUnit(unit: string): string | null {
  return shortPieces.has(unit.trim().toLowerCase().replace(/\.$/, "")) ? "piece" : null;
}
