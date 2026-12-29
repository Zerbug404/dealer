// The cart in the browser (decision 0011): variant ids and quantities only, kept in
// localStorage per store. Prices never live here; the server prices every view.
import { maxLineQuantity, orderTotals } from "@/modules/orders/rules";

export type CartLine = { variantId: string; quantity: number };

/** The most lines a cart holds. */
export const maxCartLines = 100;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function cartKey(storeId: string): string {
  return `dealer:cart:${storeId}`;
}

/**
 * The lines in a stored cart, whatever was stored: unknown shapes, bad ids and bad
 * quantities are dropped, repeated variants keep their first line, and only the
 * first maxCartLines lines count.
 */
export function parseCart(raw: string | null): CartLine[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const lines: CartLine[] = [];
  for (const item of value) {
    if (lines.length === maxCartLines) break;
    if (typeof item !== "object" || item === null) continue;
    const { variantId, quantity } = item as Record<string, unknown>;
    if (typeof variantId !== "string" || !uuidPattern.test(variantId)) continue;
    if (!Number.isSafeInteger(quantity) || (quantity as number) < 1) continue;
    const id = variantId.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    lines.push({ variantId: id, quantity: Math.min(quantity as number, maxLineQuantity) });
  }
  return lines;
}

/** The cart with a quantity added to a line, or a new line at the end. */
export function addLine(lines: readonly CartLine[], line: CartLine): CartLine[] {
  const id = line.variantId.toLowerCase();
  const existing = lines.find((item) => item.variantId === id);
  if (!existing)
    return lines.length >= maxCartLines ? [...lines] : [...lines, { ...line, variantId: id }];
  return lines.map((item) =>
    item === existing
      ? { ...item, quantity: Math.min(item.quantity + line.quantity, maxLineQuantity) }
      : item,
  );
}

/** Whether an add would change the cart: "full" at the most lines, "limit" at the most of one item. */
export type AddOutcome = "added" | "full" | "limit";

/** What adding a line does, so the buyer is only told it was added when it was. */
export function addOutcome(lines: readonly CartLine[], line: CartLine): AddOutcome {
  const id = line.variantId.toLowerCase();
  const existing = lines.find((item) => item.variantId === id);
  if (existing) return existing.quantity >= maxLineQuantity ? "limit" : "added";
  return lines.length >= maxCartLines ? "full" : "added";
}

/** What the buyer reads when nothing was added. */
export const addProblemText: Record<Exclude<AddOutcome, "added"> | "not-saved", string> = {
  full: `Not added. Your cart is full (${maxCartLines} products).`,
  limit: "Not added. Your cart already has the most you can order of this.",
  "not-saved": "Not added. This browser could not save your cart.",
};

export type QuantityChange = { variantId: string; name: string; from: number; to: number };

/**
 * The lines whose quantity the server changed to fit the store's minimum order or
 * pack size, so the buyer is always told.
 */
export function quantityChanges(
  asked: readonly CartLine[],
  priced: readonly {
    variantId: string;
    productName: string;
    variantLabel: string;
    quantity: number;
  }[],
): QuantityChange[] {
  const before = new Map(asked.map((line) => [line.variantId, line.quantity]));
  return priced.flatMap((line) => {
    const from = before.get(line.variantId);
    if (from === undefined || from === line.quantity) return [];
    const name = line.variantLabel ? `${line.productName}, ${line.variantLabel}` : line.productName;
    return [{ variantId: line.variantId, name, from, to: line.quantity }];
  });
}

/** Whether any item in both carts has another price, for example after the buyer changed. */
export function pricesDiffer(
  before: readonly { variantId: string; unitPrice: number }[],
  after: readonly { variantId: string; unitPrice: number }[],
): boolean {
  const old = new Map(before.map((line) => [line.variantId, line.unitPrice]));
  return after.some((line) => (old.get(line.variantId) ?? line.unitPrice) !== line.unitPrice);
}

/** The cart with one line's quantity replaced, or the line removed when it is 0. */
export function setLine(
  lines: readonly CartLine[],
  variantId: string,
  quantity: number,
): CartLine[] {
  const id = variantId.toLowerCase();
  if (quantity <= 0) return lines.filter((item) => item.variantId !== id);
  return lines.map((item) =>
    item.variantId === id ? { ...item, quantity: Math.min(quantity, maxLineQuantity) } : item,
  );
}

/** How many products a cart holds, for the header button: one per line, as in the order message. */
export function cartItemCount(lines: readonly CartLine[]): number {
  return lines.length;
}

/**
 * The subtotal of priced lines in cents, through the order rules so the cart and
 * checkout always agree. Throws RangeError past the safe integer range.
 */
export function cartSubtotal(lines: readonly { unitPrice: number; quantity: number }[]): number {
  return orderTotals(lines, 0).subtotal;
}

/**
 * The cart's total in cents from prices already read from the server, or null while any line
 * has no known price: a total is shown whole or not at all.
 */
export function knownTotal(
  lines: readonly CartLine[],
  prices: ReadonlyMap<string, number>,
): number | null {
  let total = 0;
  for (const { variantId, quantity } of lines) {
    const price = prices.get(variantId);
    if (price === undefined) return null;
    total += price * quantity;
  }
  return Number.isSafeInteger(total) ? total : null;
}

// Browser storage -----------------------------------------------------------------

const changeEvent = "dealer:cart";

export function readStoredCart(storeId: string): string | null {
  try {
    return window.localStorage.getItem(cartKey(storeId));
  } catch {
    return null;
  }
}

/**
 * Saves the cart and tells every cart view in this tab. Other tabs hear "storage".
 * False when the browser refused (storage full or blocked): the cart stays as it was.
 */
export function writeStoredCart(storeId: string, lines: readonly CartLine[]): boolean {
  let saved = true;
  try {
    if (lines.length === 0) window.localStorage.removeItem(cartKey(storeId));
    else window.localStorage.setItem(cartKey(storeId), JSON.stringify(lines));
  } catch {
    saved = false;
  }
  window.dispatchEvent(new Event(changeEvent));
  return saved;
}

export function subscribeToCart(callback: () => void): () => void {
  window.addEventListener(changeEvent, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(changeEvent, callback);
    window.removeEventListener("storage", callback);
  };
}
