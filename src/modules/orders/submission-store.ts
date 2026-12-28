// The checkout being sent, kept in this browser until its outcome is known (decision 0028).
// Client-safe. Holds a random id, when it was made and cart lines: never a name, a phone number
// or a price.
import { parseCart, type CartLine } from "@/modules/storefront/cart-store";

export type Submission = {
  id: string;
  /** When the id was made, in milliseconds. */
  at: number;
  /** The cart when the buyer last pressed Send. */
  cart: CartLine[];
  /** What was sent: the cart as the store could sell it. */
  sent: SentLine[];
};

/** A cart line with the unit the buyer saw. */
export type SentLine = CartLine & { unit?: string };

/** The database gives an order back for 24 hours (app.find_submission). */
const lifetime = 24 * 60 * 60 * 1000;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const key = (storeId: string) => `dealer:checkout:${storeId}`;

export function isFresh(submission: Submission, now: number): boolean {
  return submission.at <= now && now - submission.at < lifetime;
}

/** The stored checkout, or null when it is missing, malformed or over a day old. */
export function parseSubmission(raw: string | null, now: number): Submission | null {
  if (!raw) return null;
  let value: Partial<Record<keyof Submission, unknown>> | null;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value?.id !== "string" || !uuidPattern.test(value.id)) return null;
  if (typeof value.at !== "number") return null;
  const submission = {
    id: value.id,
    at: value.at,
    cart: parseCart(JSON.stringify(value.cart ?? null)),
    sent: parseSent(value.sent),
  };
  return submission.sent.length > 0 && isFresh(submission, now) ? submission : null;
}

function parseSent(value: unknown): SentLine[] {
  const units = new Map<string, string>();
  for (const item of Array.isArray(value) ? value : []) {
    const { variantId, unit } = (item ?? {}) as Record<string, unknown>;
    if (typeof variantId !== "string" || typeof unit !== "string") continue;
    if (unit.length > 0 && unit.length <= 20) units.set(variantId, unit);
  }
  return parseCart(JSON.stringify(value ?? null)).map((line) => {
    const unit = units.get(line.variantId);
    return unit === undefined ? line : { ...line, unit };
  });
}

export function readSubmission(storeId: string): Submission | null {
  try {
    return parseSubmission(window.localStorage.getItem(key(storeId)), Date.now());
  } catch {
    return null;
  }
}

/** Keeps the checkout for a later visit. A browser that blocks storage only loses that. */
export function writeSubmission(storeId: string, submission: Submission | null): void {
  try {
    if (submission) window.localStorage.setItem(key(storeId), JSON.stringify(submission));
    else window.localStorage.removeItem(key(storeId));
  } catch {
    // The page still holds it.
  }
}

/**
 * The lines to ask about when checkout opens: what was sent if the cart is as it was then (or is
 * empty), otherwise the cart now, so a change the buyer made since is noticed.
 */
export function linesToCheck(submission: Submission, cart: readonly CartLine[]): SentLine[] {
  const unchanged = cart.length === 0 || JSON.stringify(cart) === JSON.stringify(submission.cart);
  return unchanged ? submission.sent : [...cart];
}
