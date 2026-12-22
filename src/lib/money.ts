// Money helpers (docs/rules/money.md). Amounts are integer cents; no floating
// point is used for arithmetic. Cents stay below Number.MAX_SAFE_INTEGER because
// the database allows at most 10^11 (one billion rupees).

export const maxCents = 100_000_000_000;

/**
 * Reads a price typed by a person or found in a spreadsheet, such as "Rs 1,250.50",
 * "1250.5", "LKR 1,250" or "1250". Returns cents, or null when it is not a valid
 * amount of at most 2 decimals, or is negative or too large.
 */
export function parseMoney(input: string | number): number | null {
  const text = String(input)
    .trim()
    .replace(/^(rs\.?|lkr)\s*/i, "")
    .replace(/,/g, "")
    .replace(/\s+/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const whole = match[1] ?? "";
  const fraction = match[2] ?? "";
  if (whole.length > 12) return null;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents <= maxCents ? cents : null;
}

/** Throws unless `cents` is a whole number from 0 to maxCents. */
function assertCents(cents: number): void {
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > maxCents) {
    throw new RangeError(`Not a valid amount in cents: ${cents}`);
  }
}

/**
 * Raises or lowers an amount by a percentage with up to 2 decimals (for example
 * -12.5), rounding half up to the cent once. Never returns less than zero.
 */
export function changeByPercent(cents: number, percent: number): number {
  assertCents(cents);
  if (!Number.isFinite(percent)) throw new RangeError(`Not a valid percentage: ${percent}`);
  const basisPoints = Math.round(percent * 100); // 12.5% -> 1250
  // cents * (10000 + bp) / 10000, rounded half up, in integers.
  const scaled = cents * (10_000 + basisPoints);
  const result = Math.floor((scaled + 5_000) / 10_000);
  return Math.min(Math.max(result, 0), maxCents);
}

/** A percentage raise would take a price past the largest allowed amount. */
export class PriceTooHighError extends Error {
  constructor() {
    super("Price too high");
    this.name = "PriceTooHighError";
  }
}

/**
 * The new price for a bulk percentage change. A priced item never drops to free (a
 * cut stops at 1 cent), and a raise past the largest amount throws PriceTooHighError.
 */
export function changePriceByPercent(cents: number, percent: number): number {
  const result = changeByPercent(cents, percent);
  if (result >= maxCents && cents < maxCents) throw new PriceTooHighError();
  return cents > 0 ? Math.max(result, 1) : result;
}

/**
 * Takes a percentage given in basis points (1 to 9,999, so 2,000 is 20 %) off an
 * amount, rounding half up to the cent once. Integers only.
 */
export function takePercentOff(cents: number, basisPoints: number): number {
  assertCents(cents);
  if (!Number.isInteger(basisPoints) || basisPoints < 1 || basisPoints > 9_999) {
    throw new RangeError(`Not a valid percentage in basis points: ${basisPoints}`);
  }
  return Math.floor((cents * (10_000 - basisPoints) + 5_000) / 10_000);
}

/** Screen format: "Rs 12,990", or "Rs 12,990.50" when there are cents. */
export function formatMoney(cents: number): string {
  assertCents(cents);
  const rupees = Math.floor(cents / 100);
  const rest = cents % 100;
  const whole = rupees.toLocaleString("en-US");
  return rest === 0 ? `Rs ${whole}` : `Rs ${whole}.${String(rest).padStart(2, "0")}`;
}

/** Bill format: "LKR 12,990.00", always with cents (docs/rules/money.md). */
export function formatBillMoney(cents: number, currency = "LKR"): string {
  assertCents(cents);
  const rupees = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, "0");
  return `${currency} ${rupees.toLocaleString("en-US")}.${rest}`;
}

/** Plain number for spreadsheets: "12990" or "12990.5". */
export function moneyForExport(cents: number): string {
  assertCents(cents);
  const rupees = Math.floor(cents / 100);
  const rest = cents % 100;
  if (rest === 0) return String(rupees);
  return `${rupees}.${String(rest).padStart(2, "0").replace(/0$/, "")}`;
}
