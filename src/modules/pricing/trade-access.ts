import { sql } from "drizzle-orm";
import { withUser } from "@/lib/tenancy";
import type { TradeAccessStatus } from "./schema";

// Trade access for buyers (docs/specs/M3-pricing.md). Every call runs with only
// app.user_id set; the database checks that the user is a member of the buyer
// business, so the "buying as" id is never trusted here.

/** What a request did: the record's status after it, or "limited" by a rate limit. */
export type TradeRequestOutcome = TradeAccessStatus | "limited";

const outcomes = new Set<string>(["requested", "approved", "declined", "revoked", "limited"]);

/**
 * Sends or reopens a request for trade prices at a store. Returns null when the
 * person may not ask: not a member of the buyer business, no such open store, or
 * their own store. Throws on a message over 500 characters.
 */
export async function requestTradeAccess(
  userId: string,
  storeSlug: string,
  buyerBusinessId: string,
  message: string | null,
): Promise<TradeRequestOutcome | null> {
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ outcome: string | null }>(
      sql`select app.request_trade_access(${storeSlug}, ${buyerBusinessId}::uuid, ${message}) as outcome`,
    );
    const outcome = row?.outcome ?? null;
    return outcome !== null && outcomes.has(outcome) ? (outcome as TradeRequestOutcome) : null;
  });
}

export type MyTradeAccess = {
  status: TradeAccessStatus;
  /** The buyer-facing label of the list, only while approved. */
  listLabel: string | null;
  /** The list shows Retail crossed out next to a lower price (false unless approved). */
  showRetailStrike: boolean;
  requestedAt: Date;
  decidedAt: Date | null;
};

/** The buyer business's own record at a store, or null when there is none. */
export async function myTradeAccess(
  userId: string,
  storeSlug: string,
  buyerBusinessId: string,
): Promise<MyTradeAccess | null> {
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{
      status: TradeAccessStatus;
      list_label: string | null;
      show_retail_strike: boolean | null;
      requested_at: string | Date;
      decided_at: string | Date | null;
    }>(
      sql`select status, list_label, show_retail_strike, requested_at, decided_at
          from app.my_trade_access(${storeSlug}, ${buyerBusinessId}::uuid)`,
    );
    if (!row) return null;
    return {
      status: row.status,
      listLabel: row.list_label,
      showRetailStrike: row.show_retail_strike === true,
      requestedAt: new Date(row.requested_at),
      decidedAt: row.decided_at === null ? null : new Date(row.decided_at),
    };
  });
}
