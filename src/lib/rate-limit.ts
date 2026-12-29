import { sql } from "drizzle-orm";
import { withGuest } from "./tenancy";

// Request limits shared by every server instance (decision 0010): one counter per
// key and fixed window in Postgres, counted by app.hit_rate_limit. Keys name an
// action and an anonymous id, never personal data such as an IP address.

/** Limits per action: at most `max` hits in a window of `seconds`. */
export const rateLimits = {
  // Room for a few taken addresses: every attempt that reaches the database counts.
  createBusiness: { max: 10, seconds: 3_600 },
  // Checks while typing a store link, per person. Without a limit they could list every store.
  checkSlug: { max: 120, seconds: 3_600 },
  // Every beacon of one open store, so sessions minted per request stop somewhere.
  storeEvents: { max: 3_000, seconds: 600 },
  storeSessionEvents: { max: 120, seconds: 600 },
  // Per member and business: fast typing fits, a loop does not.
  workspaceSearch: { max: 120, seconds: 60 },
  // Per order link: opening and saving a bill fits, making PDFs in a loop does not.
  orderBillPdf: { max: 30, seconds: 600 },
  // Codes and setups one person can send. Supabase also limits them, but by address,
  // which everyone shares when our server asks.
  twoStepCode: { max: 10, seconds: 600 },
  twoStepSetup: { max: 10, seconds: 3_600 },
  // Per signed-in buyer, who skips the Turnstile check: well under what one store takes
  // from everyone (300 an hour, migration 0017), so one person cannot close a checkout.
  buyerOrders: { max: 30, seconds: 3_600 },
  // Per business and per person, counted per link: a little more than 3,000 pictures in 5 minutes needs.
  imageLinks: { max: 720, seconds: 60 },
  // Per business: a flood of orders must not flood its members or use up the email plan.
  newOrderEmail: { max: 30, seconds: 3_600 },
  // Counted per recipient, as Resend's free plan does: 100 a day in all, from midnight UTC,
  // which is also where a one-day window starts. One store can use at most about half.
  // Raise both when the email plan changes.
  storeEmailsPerDay: { max: 50, seconds: 86_400 },
  allEmailsPerDay: { max: 95, seconds: 86_400 },
  // The alert that the platform's day is used up.
  emailLimitAlert: { max: 1, seconds: 86_400 },
  // The alert that beta registrations are being refused (migration 0033 holds that limit).
  betaLimitAlert: { max: 1, seconds: 86_400 },
  // At most a third of the platform's day goes to trade requests; the rest is for orders.
  tradeEmailsPerDay: { max: 30, seconds: 86_400 },
  // Per person, so one account cannot use up that third.
  tradeEmailsPerSender: { max: 5, seconds: 86_400 },
  // Per store, counted per recipient, so requests leave most of its 50 for its orders.
  tradeEmailsPerStore: { max: 15, seconds: 86_400 },
  // Per request, which is emailed once however often its form is sent.
  tradeRequestEmail: { max: 1, seconds: 86_400 },
  // Per store that DEALER approved or is checking: each new name sends DEALER an email.
  storeRename: { max: 3, seconds: 86_400 },
  // Per person, end date and ten minutes: a second press must not send a second invitation.
  demoInvitation: { max: 1, seconds: 600 },
} as const;

/** The key for an action, from fixed words and ids only. */
export function rateLimitKey(...parts: string[]): string {
  // Parts never hold ":", so two different keys can never read the same.
  if (parts.length === 0 || !parts.every((part) => /^[a-z0-9-]+$/i.test(part))) {
    throw new RangeError("Not a rate limit key");
  }
  const key = parts.join(":");
  if (key.length > 200) throw new RangeError("Not a rate limit key");
  return key;
}

/**
 * Counts `hits` (one unless given) for `key` and returns true while the current window
 * allows all of them. One database round trip.
 */
export async function hitRateLimit(
  key: string,
  limit: { max: number; seconds: number },
  hits = 1,
): Promise<boolean> {
  const rows = await withGuest(({ tx }) =>
    tx.execute<{ allowed: boolean }>(
      sql`select bool_and(app.hit_rate_limit(${key}, ${limit.max}::int, ${limit.seconds}::int))
        as allowed from generate_series(1, ${hits}::int)`,
    ),
  );
  return rows[0]?.allowed === true;
}
