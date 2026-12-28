// Pure order rules (client-safe): status moves, totals, edits, quantity steps, order
// numbers and the WhatsApp messages (docs/specs/M4-orders.md). The database keeps the
// same transitions and totals in db/migrations/0017_orders.sql.

import { countUnits, unitName } from "@/modules/catalog/units";
import { formatMoney } from "@/lib/money";
import { normaliseWhatsapp } from "@/modules/accounts/rules";

/** The order statuses (the migration's check constraint lists the same). */
export const orderStatuses = [
  "pending",
  "confirmed",
  "completed",
  "declined",
  "cancelled",
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

// Status moves -----------------------------------------------------------------------

const moves: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["confirmed", "declined"],
  confirmed: ["completed", "cancelled"],
  completed: [],
  declined: [],
  cancelled: [],
};

/** True when an order may move from one status to the other. */
export function canMove(from: OrderStatus, to: OrderStatus): boolean {
  return moves[from].includes(to);
}

/** Only a pending order's lines, quantities and discount can change. */
export function isEditable(status: OrderStatus): boolean {
  return status === "pending";
}

/** A move that needs a short reason the buyer sees. */
export function needsReason(to: OrderStatus): boolean {
  return to === "declined" || to === "cancelled";
}

/** The seller's actions for an order in this status, in the order they are shown. */
export type OrderAction = "edit" | "confirm" | "decline" | "share" | "complete" | "cancel";

export function orderActions(status: OrderStatus): OrderAction[] {
  switch (status) {
    case "pending":
      return ["edit", "confirm", "decline"];
    case "confirmed":
      return ["share", "complete", "cancel"];
    default:
      return [];
  }
}

export const maxReasonLength = 500;
export const maxNoteLength = 1000;

/**
 * Text a member writes on an order (a reason the buyer sees, an internal note):
 * control and direction-changing characters removed, line breaks kept, trimmed.
 */
export function cleanOrderText(input: string): string {
  return (
    input
      .replace(/\r\n?/g, "\n")
      // C0 and C1 controls (not the line break) and direction marks; the zero-width
      // joiners U+200C and U+200D stay, since Sinhala needs them.
      .replace(
        /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
        "",
      )
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
      .trim()
  );
}

/** A reason cleaned and checked: null when empty or too long. */
export function cleanReason(input: string): string | null {
  const reason = cleanOrderText(input);
  return reason.length >= 1 && reason.length <= maxReasonLength ? reason : null;
}

// Quantities -------------------------------------------------------------------------

export type QuantityRule = { minOrderQty: number; packSize: number };

/** The smallest quantity the product can be ordered in: whole packs, at least the minimum. */
export function smallestQuantity({ minOrderQty, packSize }: QuantityRule): number {
  return Math.ceil(Math.max(minOrderQty, 1) / packSize) * packSize;
}

/** True when the quantity is a whole number of packs and at least the minimum. */
export function isValidQuantity(quantity: number, rule: QuantityRule): boolean {
  return (
    Number.isSafeInteger(quantity) &&
    quantity >= rule.minOrderQty &&
    quantity <= maxLineQuantity &&
    quantity % rule.packSize === 0
  );
}

export const maxLineQuantity = 100_000;

/** One step up or down the stepper, never below the smallest quantity. */
export function stepQuantity(quantity: number, rule: QuantityRule, direction: 1 | -1): number {
  const smallest = smallestQuantity(rule);
  const next = quantity + direction * rule.packSize;
  if (next < smallest) return smallest;
  return Math.min(next, largestQuantity(rule));
}

/** The largest whole number of packs within the line limit. */
export function largestQuantity({ packSize }: QuantityRule): number {
  return Math.floor(maxLineQuantity / packSize) * packSize;
}

/** The nearest valid quantity to whatever was typed. */
export function fitQuantity(input: number, rule: QuantityRule): number {
  const smallest = smallestQuantity(rule);
  if (!Number.isFinite(input) || input <= smallest) return smallest;
  const packs = Math.round(input / rule.packSize);
  return Math.min(Math.max(packs * rule.packSize, smallest), largestQuantity(rule));
}

// Totals -----------------------------------------------------------------------------

export type PricedLine = { unitPrice: number; quantity: number };

export type OrderTotals = {
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
};

export type DeliveryRule = { fee: number; freeOver: number | null };

/** The delivery fee for a subtotal: free from the threshold up, when there is one. */
export function deliveryFee(subtotal: number, rule: DeliveryRule): number {
  return rule.freeOver !== null && subtotal >= rule.freeOver ? 0 : rule.fee;
}

/** Totals in cents. Line totals are exact (integer price times quantity). */
export function orderTotals(lines: readonly PricedLine[], fee: number, discount = 0): OrderTotals {
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal < 0)
    throw new RangeError("Subtotal out of range");
  if (discount < 0 || discount > subtotal) throw new RangeError("Discount out of range");
  return { subtotal, deliveryFee: fee, discount, total: subtotal + fee - discount };
}

/** How far a subtotal is from free delivery, or null when there is no threshold or it is met. */
export function freeDeliveryShortfall(subtotal: number, rule: DeliveryRule): number | null {
  if (rule.freeOver === null || subtotal >= rule.freeOver) return null;
  return rule.freeOver - subtotal;
}

// Seller edits -----------------------------------------------------------------------

export type EditableLine = PricedLine & { id: string } & QuantityRule;

export type OrderEdit = {
  /** New quantities by line id; lines left out keep theirs. */
  quantities: Record<string, number>;
  /** Lines to remove. */
  removed: string[];
  /** The one discount, in cents. */
  discount: number;
};

/** The largest order subtotal, in cents (the migration's check). */
export const maxSubtotal = 10_000_000_000_000;

export type EditProblem = "no-lines" | "quantity" | "discount" | "unknown-line";

/**
 * Applies a seller's edit to a pending order's lines. Returns the lines that remain
 * with their new quantities and the new totals, or the first problem found.
 */
export function applyEdit(
  lines: readonly EditableLine[],
  edit: OrderEdit,
  fee: number,
): { ok: true; lines: EditableLine[]; totals: OrderTotals } | { ok: false; problem: EditProblem } {
  const ids = new Set(lines.map((line) => line.id));
  for (const id of [...Object.keys(edit.quantities), ...edit.removed]) {
    if (!ids.has(id)) return { ok: false, problem: "unknown-line" };
  }
  const removed = new Set(edit.removed);
  const kept = lines
    .filter((line) => !removed.has(line.id))
    .map((line) => ({ ...line, quantity: edit.quantities[line.id] ?? line.quantity }));
  if (kept.length === 0) return { ok: false, problem: "no-lines" };
  if (kept.some((line) => !isValidQuantity(line.quantity, line))) {
    return { ok: false, problem: "quantity" };
  }
  const subtotal = kept.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  // The database caps a subtotal at 10^13 cents; beyond it, a quantity is too large.
  if (!Number.isSafeInteger(subtotal) || subtotal > maxSubtotal) {
    return { ok: false, problem: "quantity" };
  }
  if (!Number.isSafeInteger(edit.discount) || edit.discount < 0 || edit.discount > subtotal) {
    return { ok: false, problem: "discount" };
  }
  return { ok: true, lines: kept, totals: orderTotals(kept, fee, edit.discount) };
}

// Numbers ----------------------------------------------------------------------------

/**
 * The default order number prefix: the first two letters of the business name in
 * capitals, or "OR" (app.default_order_prefix in the migration does the same).
 */
export function defaultOrderPrefix(businessName: string): string {
  const letters = businessName.replace(/[^A-Za-z]/g, "");
  return letters.length >= 2 ? letters.slice(0, 2).toUpperCase() : "OR";
}

export const orderPrefixPattern = /^[A-Z]{2,6}$/;

/** "HL-00042": the prefix and at least five digits. */
export function formatOrderNumber(prefix: string, number: number): string {
  return `${prefix}-${String(number).padStart(5, "0")}`;
}

// Phone numbers ----------------------------------------------------------------------

/**
 * A buyer's WhatsApp number as stored on an order: international digits without
 * the plus (94771234567), or null when it is not a valid number.
 */
export function orderPhone(input: string): string | null {
  return normaliseWhatsapp(input)?.slice(1) ?? null;
}

// WhatsApp messages ------------------------------------------------------------------

/** The parts every checkout message must carry, as they appear in a template. */
export const messageParts = ["{number}", "{items}", "{total}", "{link}"] as const;

export const defaultMessageTemplate =
  "Hello {store}, I'd like to place order {number}: {items}, total {total}. Order details: {link}";

export const maxTemplateLength = 500;

/**
 * A template as it is saved, previewed and sent: line breaks, blank lines and spaces
 * stay as the owner typed them. Only the ends are trimmed, and tabs become spaces.
 */
export function cleanTemplate(text: string): string {
  return text
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(/[^\S\n]/g, " ")
    .trim();
}

/** True when a template has every required part and fits. */
export function isValidTemplate(template: string): boolean {
  return (
    template.length <= maxTemplateLength && messageParts.every((part) => template.includes(part))
  );
}

export type CheckoutMessage = {
  store: string;
  number: string;
  /** From `orderContents`. */
  items: string;
  total: number;
  link: string;
};

/**
 * What an order holds: "1 product, 10 pieces", or only "3 products" when its lines have
 * different units or a unit is not known.
 */
export function orderContents(
  products: number,
  lines: readonly { quantity: number; unit?: string | null }[] = [],
): string {
  const count = `${products.toLocaleString("en-US")} ${products === 1 ? "product" : "products"}`;
  const units = new Set(lines.map((line) => (line.unit ? unitName(line.unit) : null)));
  const [unit] = units;
  if (units.size !== 1 || !unit) return count;
  const total = lines.reduce((sum, line) => sum + line.quantity, 0);
  return `${count}, ${singleLine(countUnits(total, unit))}`;
}

/**
 * The buyer's message to the seller. A template missing a required part falls back
 * to the default, so the number, total and link are always present. Values are
 * placed once, so text inside them is never read as a placeholder.
 */
export function checkoutMessage(template: string, values: CheckoutMessage): string {
  const chosen = isValidTemplate(template) ? template : defaultMessageTemplate;
  const filled: Record<string, string> = {
    "{store}": singleLine(values.store),
    "{number}": values.number,
    "{items}": values.items,
    "{total}": formatMoney(values.total),
    "{link}": values.link,
  };
  return chosen.replace(/\{(store|number|items|total|link)\}/g, (part) => filled[part]!);
}

export type ShareMessage = {
  store: string;
  number: string;
  status: OrderStatus;
  total: number;
  link: string;
  /** The order's bill, when one was issued and is not void. */
  bill?: { name: string; number: string; total: number } | null;
};

const shareLines: Partial<Record<OrderStatus, string>> = {
  confirmed: "is confirmed",
  completed: "is completed",
  declined: "was declined",
  cancelled: "was cancelled",
};

/** The seller's message to the buyer about their order. */
export function shareMessage(values: ShareMessage): string {
  const state = shareLines[values.status] ?? "is received";
  const greeting = `Hello from ${singleLine(values.store)}. Your order ${values.number} ${state}`;
  if (values.bill) {
    return `${greeting}. ${values.bill.name} ${values.bill.number}, total ${formatMoney(values.bill.total)}. Order details: ${values.link}`;
  }
  return `${greeting}, total ${formatMoney(values.total)}. Order details: ${values.link}`;
}

/** The seller's message with an order's new link, whatever its status. */
export function newLinkMessage(values: { store: string; number: string; link: string }): string {
  return `Hello from ${singleLine(values.store)}. Here is the new link to your order ${values.number}: ${values.link}`;
}

/** Text from people on one line, without control or direction-changing characters. */
export function singleLine(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Order page ---------------------------------------------------------------------------

export const orderStatusLabels: Record<OrderStatus, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
};

/** The buyer's message to the store about an order they placed. */
export function buyerMessage(values: { store: string; number: string; link: string }): string {
  return `Hello ${singleLine(values.store)}, about my order ${values.number}: ${values.link}`;
}
