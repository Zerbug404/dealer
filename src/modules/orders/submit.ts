// Saving an order from a store's checkout (docs/specs/M4-orders.md, ticket 5). The
// database prices every line again, checks the store's rules and the expected total,
// and saves the order in one transaction (app.submit_order). The checkout's submission id
// makes sending it again safe: it gives back the first order (decision 0028). This runs with
// only the person (withUser) or nobody (withGuest) set, never with a store or business context.
import { sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { withGuest, withUser } from "@/lib/tenancy";

export type OrderLine = {
  variantId: string;
  quantity: number;
  /** The unit the buyer reviewed; the order is refused when the product now has another. */
  unit?: string;
};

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
  "changed" | "unavailable" | "unit" | "quantity" | "method" | "limited" | "refused";

type SavedOrder = {
  orderId: string;
  number: number;
  prefix: string;
  /** Null once the seller replaced the link: the new one comes only from them. */
  token: string | null;
  total: number;
  /** How many lines the order has. */
  lines: number;
  /** The browser with the given secret may now open the order in full (decision 0030). */
  recognised: boolean;
};

/** An order this checkout already saved. `same` is false when it holds something else. */
export type EarlierOrder = SavedOrder & { outcome: "saved"; same: boolean };

/** "used": the id belongs to an order this person may not see, or one over a day old. */
export type SubmissionResult = EarlierOrder | { outcome: "none" | "used" | "refused" };

export type SubmitResult =
  (SavedOrder & { outcome: "created" }) | EarlierOrder | { outcome: SubmitRefusal | "used" };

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
  order_lines: number | null;
  order_same: boolean | null;
  order_recognised: boolean | null;
};

const refusals: readonly string[] = [
  "changed",
  "unavailable",
  "unit",
  "quantity",
  "method",
  "limited",
  "refused",
  "used",
];

/**
 * Saves the order, or says why not. `buyerBusinessId` is the business a signed-in
 * person orders for (null for a guest or a person ordering for themselves); the
 * database checks they are a member. The same `submissionId` never saves a second order:
 * it gives the first one back. Throws InvalidOrderError for malformed input.
 */
export async function submitOrder(input: {
  userId: string | null;
  buyerBusinessId: string | null;
  storeSlug: string;
  sessionId: string;
  lines: readonly OrderLine[];
  details: OrderDetails;
  expectedTotal: number;
  submissionId?: string | null;
  /** The hash of a secret the buyer's browser gets, so a guest's order opens in it. */
  browserHash?: string | null;
}): Promise<SubmitResult> {
  const row = await callOrder(
    input.userId,
    sql`select * from app.submit_order(
      ${input.storeSlug}, ${input.buyerBusinessId}::uuid, ${input.sessionId}::uuid,
      ${JSON.stringify(input.lines)}::jsonb, ${JSON.stringify(input.details)}::jsonb,
      ${input.expectedTotal}::bigint, ${input.submissionId ?? null}::uuid,
      ${input.browserHash ?? null})`,
  );
  if (row.outcome === "created") return { outcome: "created", ...savedOrder(row) };
  if (row.outcome === "saved") return earlierOrder(row);
  if (refusals.includes(row.outcome)) return { outcome: row.outcome as SubmitRefusal | "used" };
  throw new Error(`Unknown submit outcome ${row.outcome}`);
}

/**
 * What became of a checkout sent with this id. `buyerBusinessId`, `lines` and `details` are only
 * compared with the saved order; leave `details` null when the page does not know them.
 */
export async function findSubmission(input: {
  userId: string | null;
  storeSlug: string;
  submissionId: string;
  buyerBusinessId: string | null;
  lines: readonly OrderLine[];
  details: OrderDetails | null;
  browserHash?: string | null;
}): Promise<SubmissionResult> {
  const row = await callOrder(
    input.userId,
    sql`select * from app.find_submission(
      ${input.storeSlug}, ${input.submissionId}::uuid, ${input.buyerBusinessId}::uuid,
      ${JSON.stringify(input.lines)}::jsonb,
      ${input.details && JSON.stringify(input.details)}::jsonb, ${input.browserHash ?? null})`,
  );
  if (row.outcome === "saved") return earlierOrder(row);
  if (row.outcome === "none" || row.outcome === "used" || row.outcome === "refused") {
    return { outcome: row.outcome };
  }
  throw new Error(`Unknown submission outcome ${row.outcome}`);
}

async function callOrder(userId: string | null, query: SQL): Promise<Row> {
  const run = async ({ tx }: { tx: Transaction }) => tx.execute<Row>(query);
  let rows: Row[];
  try {
    rows = userId ? await withUser(userId, run) : await withGuest(run);
  } catch (error) {
    if (isInvalidInput(error)) throw new InvalidOrderError();
    throw error;
  }
  const row = rows[0];
  if (!row) throw new Error("The order function returned no row");
  return row;
}

function savedOrder(row: Row): SavedOrder {
  return {
    orderId: row.order_id!,
    number: Number(row.order_number),
    prefix: row.order_prefix!,
    token: row.order_token,
    total: Number(row.order_total),
    lines: Number(row.order_lines),
    recognised: row.order_recognised === true,
  };
}

function earlierOrder(row: Row): EarlierOrder {
  return { outcome: "saved", ...savedOrder(row), same: row.order_same === true };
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
