import { sql } from "drizzle-orm";
import { withGuest } from "./tenancy";

// Request limits shared by every server instance (decision 0010): one counter per
// key and fixed window in Postgres, counted by app.hit_rate_limit. Keys name an
// action and an anonymous id, never personal data such as an IP address.

/** Limits per action: at most `max` hits in a window of `seconds`. */
export const rateLimits = {
  // Room for a few taken addresses: every attempt that reaches the database counts.
  createBusiness: { max: 10, seconds: 3_600 },
  // Every beacon of one open store, so sessions minted per request stop somewhere.
  storeEvents: { max: 3_000, seconds: 600 },
  storeSessionEvents: { max: 120, seconds: 600 },
  // Per member and business: fast typing fits, a loop does not.
  workspaceSearch: { max: 120, seconds: 60 },
  // Codes and setups one person can send. Supabase also limits them, but by address,
  // which everyone shares when our server asks.
  twoStepCode: { max: 10, seconds: 600 },
  twoStepSetup: { max: 10, seconds: 3_600 },
  // Per business: a flood of orders must not flood its members or use up the email plan.
  newOrderEmail: { max: 30, seconds: 3_600 },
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
 * Counts one hit for `key` and returns true while the current window allows it.
 * One database round trip.
 */
export async function hitRateLimit(
  key: string,
  limit: { max: number; seconds: number },
): Promise<boolean> {
  const rows = await withGuest(({ tx }) =>
    tx.execute<{ allowed: boolean }>(
      sql`select app.hit_rate_limit(${key}, ${limit.max}::int, ${limit.seconds}::int) as allowed`,
    ),
  );
  return rows[0]?.allowed === true;
}
