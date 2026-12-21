import { takePercentOff } from "@/lib/money";

// Pure pricing rules (docs/rules/modules.md, dealer-domain skill). This is the only
// place a price is worked out: the store, workspace previews, exports and, from
// M4, the cart and orders all call resolvePrices.

/** What a price list contributes to a price. Retail has no rule of its own. */
export type PriceListRule = {
  id: string;
  label: string;
  isRetail: boolean;
  /** Percentage off Retail in basis points (2,000 = 20 %), or null for "enter prices". */
  percentOffBp: number | null;
  showRetailStrike: boolean;
};

export type VariantRetail = { id: string; retailPrice: number };

export type ResolvedPrice = {
  variantId: string;
  /** The price this buyer pays, in cents. */
  price: number;
  retailPrice: number;
  /** Where the price came from. */
  source: "entered" | "percent" | "retail";
  /** The list's buyer-facing label, or null when the buyer sees Retail. */
  label: string | null;
  /** True when Retail should be shown crossed out next to a lower price. */
  strikeRetail: boolean;
};

/**
 * Resolves the price of each variant for one buyer.
 *
 * `list` is the price list of the buyer's approved trade access with this seller,
 * or null (guests, buyers without approved access, and members of the seller).
 * `entered` holds that list's entered prices by variant id. An entered price wins;
 * otherwise the list's percentage off Retail, rounded half up to the cent once per
 * variant; otherwise Retail.
 */
export function resolvePrices(
  list: PriceListRule | null,
  variants: readonly VariantRetail[],
  entered: ReadonlyMap<string, number>,
): Map<string, ResolvedPrice> {
  const prices = new Map<string, ResolvedPrice>();
  const trade = list && !list.isRetail ? list : null;
  for (const variant of variants) {
    const retailPrice = variant.retailPrice;
    let price = retailPrice;
    let source: ResolvedPrice["source"] = "retail";
    const own = trade ? entered.get(variant.id) : undefined;
    if (trade && own !== undefined) {
      price = own;
      source = "entered";
    } else if (trade && trade.percentOffBp !== null) {
      price = takePercentOff(retailPrice, trade.percentOffBp);
      source = "percent";
    }
    prices.set(variant.id, {
      variantId: variant.id,
      price,
      retailPrice,
      source,
      label: trade?.label ?? null,
      strikeRetail: Boolean(trade?.showRetailStrike) && price < retailPrice,
    });
  }
  return prices;
}

/**
 * Reads a percentage typed by an owner ("20", "12.5", "12.50 %") into basis
 * points. Returns null unless it is from 0.01 to 99.99 with at most 2 decimals.
 */
export function parsePercentOff(input: string): number | null {
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/\s*%$/, ""));
  if (!match) return null;
  const basisPoints = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return basisPoints >= 1 && basisPoints <= 9_999 ? basisPoints : null;
}

/** Shows basis points as a percentage without needless zeros: "20 %", "12.5 %", "0.05 %". */
export function formatPercentOff(basisPoints: number): string {
  const whole = Math.floor(basisPoints / 100);
  const rest = basisPoints % 100;
  if (rest === 0) return `${whole} %`;
  const fraction = String(rest).padStart(2, "0").replace(/0$/, "");
  return `${whole}.${fraction} %`;
}

/** Badge hues for lists other than Retail, in creation order (docs/design/tokens.md). */
export const priceListHues = ["green", "blue", "violet", "amber", "teal", "rose"] as const;
export type PriceListHue = (typeof priceListHues)[number];

/** The hue of the list created at `position` (0 for the first list after Retail). */
export function priceListHue(position: number): PriceListHue {
  return priceListHues[((position % 6) + 6) % 6]!;
}

/** Days a declined or revoked buyer waits before asking again (app.request_trade_access). */
export const tradeRequestWaitDays = 7;

/**
 * When a buyer whose request was declined or revoked at `decidedAt` may ask again.
 * Null when they may ask now.
 */
export function nextTradeRequestAt(decidedAt: Date, now: Date): Date | null {
  const next = new Date(decidedAt.getTime() + tradeRequestWaitDays * 86_400_000);
  return next.getTime() > now.getTime() ? next : null;
}

/** The longest message a buyer can send with a trade access request. */
export const maxTradeRequestMessage = 500;
