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

/** How many items a cart holds, for the header button: one per line, as in the order message. */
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

// Browser storage -----------------------------------------------------------------

const changeEvent = "dealer:cart";

export function readStoredCart(storeId: string): string | null {
  try {
    return window.localStorage.getItem(cartKey(storeId));
  } catch {
    return null;
  }
}

/** Saves the cart and tells every cart view in this tab. Other tabs hear "storage". */
export function writeStoredCart(storeId: string, lines: readonly CartLine[]): void {
  try {
    if (lines.length === 0) window.localStorage.removeItem(cartKey(storeId));
    else window.localStorage.setItem(cartKey(storeId), JSON.stringify(lines));
  } catch {
    // Storage full or blocked: the cart stays as it was.
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeToCart(callback: () => void): () => void {
  window.addEventListener(changeEvent, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(changeEvent, callback);
    window.removeEventListener("storage", callback);
  };
}
