import { sql } from "drizzle-orm";
import type { Role } from "@/modules/accounts/schema";
import { appDatabase, type Transaction } from "./db";

/** The business does not exist or the user is not a member. Shown as a 404 page. */
export class NotFoundError extends Error {
  constructor(message = "Not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

/** The user is a member but their role does not allow the action. */
export class ForbiddenError extends Error {
  constructor(message = "Not allowed") {
    super(message);
    this.name = "ForbiddenError";
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BusinessContext = { tx: Transaction; businessId: string; userId: string; role: Role };

/**
 * Runs `fn` in a transaction scoped to one business (docs/rules/tenancy.md, rule 4).
 * Checks membership and, when `requireRole` is given, the role. Row-level security
 * then limits every query in `fn` to that business.
 */
export async function withBusiness<T>(
  businessId: string,
  userId: string,
  fn: (context: BusinessContext) => Promise<T>,
  { requireRole }: { requireRole?: Role } = {},
): Promise<T> {
  if (!uuidPattern.test(businessId) || !uuidPattern.test(userId)) throw new NotFoundError();

  return appDatabase().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.business_id', ${businessId}, true), set_config('app.user_id', ${userId}, true)`,
    );
    const rows = await tx.execute<{ role: Role }>(
      sql`select role from memberships where business_id = ${businessId} and user_id = ${userId}`,
    );
    const role = rows[0]?.role;
    if (!role) throw new NotFoundError();
    if (requireRole === "owner" && role !== "owner") throw new ForbiddenError();
    return fn({ tx, businessId, userId, role });
  });
}

export type UserContext = { tx: Transaction; userId: string };

/**
 * Runs `fn` in a transaction for a signed-in user who is not acting for a business
 * yet, such as when creating one. No business rows are visible in it.
 */
export async function withUser<T>(userId: string, fn: (context: UserContext) => Promise<T>) {
  if (!uuidPattern.test(userId)) throw new NotFoundError();
  return appDatabase().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn({ tx, userId });
  });
}

/**
 * Runs `fn` in a transaction with no user and no business: nothing in our tables is
 * visible. For security definer functions that serve signed-out visitors, such as
 * the invite page.
 */
export async function withGuest<T>(fn: (context: { tx: Transaction }) => Promise<T>) {
  return appDatabase().transaction(async (tx) => fn({ tx }));
}
