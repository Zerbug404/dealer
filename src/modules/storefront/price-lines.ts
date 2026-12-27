// What one price covers, in words (client-safe). Every store page takes its wording from here,
// so a product says the same thing on its card, its page, in the cart and at checkout. The
// amounts are worked out from the price the viewer already has (decision 0034).
import { formatMoney } from "@/lib/money";
import { countUnits, isContainer, unitName } from "@/modules/catalog/units";
import { smallestQuantity, type QuantityRule } from "@/modules/orders/rules";

/** A product's unit with its minimum order and pack size, all in that unit. */
export type SellingRule = QuantityRule & { unit: string };

/** "/ piece", shown after the price. */
export function perUnit(unit: string): string {
  return `/ ${unitName(unit)}`;
}

/**
 * How a product can be ordered: its pack, then the smallest order when that is more than one
 * pack. Empty when a single unit can be bought.
 */
export function orderSizes(rule: SellingRule): { label: string; quantity: number }[] {
  const { packSize, unit } = rule;
  const smallest = smallestQuantity(rule);
  const sizes: { label: string; quantity: number }[] = [];
  if (packSize > 1) {
    const pack = packSize.toLocaleString("en-US");
    sizes.push({
      label: isContainer(unit) ? `Sold in ${pack}s` : `Pack of ${pack}`,
      quantity: packSize,
    });
  }
  if (smallest > packSize) {
    sizes.push({ label: `Min ${countUnits(smallest, unit)}`, quantity: smallest });
  }
  return sizes;
}

/** "Min 10 pieces" and "Rs 103,000", kept apart so the amount never breaks over two lines. */
export type OrderSizeLine = { label: string; amount: string };

/**
 * The lines under a price of `cents` for one unit. With `from`, sizes have different prices
 * and `cents` is the lowest.
 */
export function orderSizeLines(rule: SellingRule, cents: number, from = false): OrderSizeLine[] {
  return orderSizes(rule).map(({ label, quantity }) => ({
    label,
    amount: `${from ? "from " : ""}${formatMoney(cents * quantity)}`,
  }));
}

/** For the seller: "Smallest order 24 pieces: Rs 9,360", or null when one unit can be bought. */
export function smallestOrderLine(rule: SellingRule, cents: number): string | null {
  const smallest = smallestQuantity(rule);
  if (smallest <= 1) return null;
  return `Smallest order ${countUnits(smallest, rule.unit)}: ${formatMoney(cents * smallest)}`;
}

/** "10 pieces", "24 pieces (2 packs)", "6 boxes": a quantity in the cart. */
export function quantityLabel({ unit, packSize }: SellingRule, quantity: number): string {
  const units = countUnits(quantity, unit);
  if (packSize <= 1 || isContainer(unit)) return units;
  return `${units} (${countUnits(Math.floor(quantity / packSize), "pack")})`;
}

/** "Total for 10 pieces: Rs 103,000", beside the quantity on the product page. */
export function quantityTotal(rule: SellingRule, quantity: number, cents: number): string {
  const label = quantityLabel(rule, quantity);
  return `${rule.packSize > 1 ? label : `Total for ${label}`}: ${formatMoney(cents * quantity)}`;
}
