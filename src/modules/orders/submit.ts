// Saving an order from a store's checkout (docs/specs/M4-orders.md, ticket 5). The
// database prices every line again, checks the store's rules and the expected total,
// and saves the order in one transaction (app.submit_order). This runs with only the
// person (withUser) or nobody (withGuest) set, never with a store or business context.
import { sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { withGuest, withUser } from "@/lib/tenancy";

export type OrderLine = { variantId: string; quantity: number };

export type OrderDetails = {
  name: string;
  /** Digits only, with the country code: 94771234567. */
  phone: string;
  shopName: string;
  method: "pickup" | "delivery";
  address: string;
  note: string;
};

export type SubmitRefusal =
  "changed" | "unavailable" | "quantity" | "method" | "limited" | "refused";

export type SubmitResult =
  | {
      outcome: "created";
      orderId: string;
      number: number;
      prefix: string;
      token: string;
      total: number;
    }
  | { outcome: SubmitRefusal };

export class InvalidOrderError extends Error {
  constructor() {
    super("The order is not valid");
    this.name = "InvalidOrderError";
  }
}

type Row = {
  outcome: string;
  order_id: string | null;
  order_number: string | number | null;
  order_prefix: string | null;
  order_token: string | null;
  order_total: string | number | null;
};

const refusals: readonly string[] = [
  "changed",
  "unavailable",
  "quantity",
  "method",
  "limited",
  "refused",
];

/**
 * Saves the order, or says why not. `buyerBusinessId` is the business a signed-in
 * person orders for (null for a guest or a person ordering for themselves); the
 * database checks they are a member. Throws InvalidOrderError for malformed input.
 */
export async function submitOrder(input: {
  userId: string | null;
  buyerBusinessId: string | null;
  storeSlug: string;
  sessionId: string;
  lines: readonly OrderLine[];
  details: OrderDetails;
  expectedTotal: number;
}): Promise<SubmitResult> {
  const run = async ({ tx }: { tx: Transaction }) =>
    tx.execute<Row>(sql`select * from app.submit_order(
      ${input.storeSlug}, ${input.buyerBusinessId}::uuid, ${input.sessionId}::uuid,
      ${JSON.stringify(input.lines)}::jsonb, ${JSON.stringify(input.details)}::jsonb,
      ${input.expectedTotal}::bigint)`);
  let rows: Row[];
  try {
    rows = input.userId ? await withUser(input.userId, run) : await withGuest(run);
  } catch (error) {
    if (isInvalidInput(error)) throw new InvalidOrderError();
    throw error;
  }
  const row = rows[0];
  if (!row) throw new Error("app.submit_order returned no row");
  if (row.outcome === "created") {
    return {
      outcome: "created",
      orderId: row.order_id!,
      number: Number(row.order_number),
      prefix: row.order_prefix!,
      token: row.order_token!,
      total: Number(row.order_total),
    };
  }
  if (refusals.includes(row.outcome)) return { outcome: row.outcome as SubmitRefusal };
  throw new Error(`Unknown submit outcome ${row.outcome}`);
}

function isInvalidInput(error: unknown): boolean {
  let current: unknown = error;
  // Drizzle wraps the driver's error; look for Postgres code 22023 along the chain.
  for (let depth = 0; current && depth < 4; depth += 1) {
    if (typeof current === "object" && (current as { code?: unknown }).code === "22023")
      return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
