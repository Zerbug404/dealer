// Pure rules for the Analytics page (docs/specs/M5-billing.md, ticket 9).
import type { AnalyticsEventKind } from "./schema";

/** The storefront funnel, in order. */
export const funnelSteps: { kind: AnalyticsEventKind; label: string }[] = [
  { kind: "visit", label: "Store visits" },
  { kind: "product_view", label: "Product views" },
  { kind: "add_to_cart", label: "Added to cart" },
  { kind: "checkout_started", label: "Checkout started" },
  { kind: "order_submitted", label: "Orders submitted" },
  { kind: "order_confirmed", label: "Orders confirmed" },
];

/**
 * A step as a whole-number percentage of the step before it, rounded half up, or
 * null when the step before has none. It can pass 100 (a visitor views many products).
 */
export function stepRate(count: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.floor((count * 200 + previous) / (2 * previous));
}
