import { sql } from "drizzle-orm";
import type { Role } from "@/modules/accounts/schema";
import { safeDatabaseError } from "./database-error";
import { appDatabase, type Transaction } from "./db";
import { isStoreSlug } from "./store-path";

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

/** Every transaction starts here, so no database error leaves with the values in it. */
async function inTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  try {
    return await appDatabase().transaction(fn);
  } catch (error) {
    throw safeDatabaseError(error);
  }
}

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

  return inTransaction(async (tx) => {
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
  return inTransaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn({ tx, userId });
  });
}

/**
 * A signed-in person, their Supabase session, and whether they entered an authenticator
 * code in it. The database checks which authenticator that was.
 */
export type AdminSession = { id: string; sessionId: string; twoStep: boolean };

/** A super admin may do everything; a restricted admin may only look (decision 0014). */
export type AdminLevel = "super" | "restricted";
export type AdminContext = UserContext & { level: AdminLevel };

/**
 * Runs `fn` for DEALER staff (docs/decisions/0013). Refuses a session without
 * two-step sign-in, and throws NotFoundError for anyone who is not a platform
 * admin. No rows are visible in it: `fn` calls the app.admin_* functions, which
 * check the person again.
 */
export async function withAdmin<T>(
  session: AdminSession,
  fn: (context: AdminContext) => Promise<T>,
) {
  if (session.twoStep !== true) throw new ForbiddenError("Two-step sign-in required");
  if (!uuidPattern.test(session.sessionId)) throw new NotFoundError();
  return withUser(session.id, async (context) => {
    await context.tx.execute(sql`select set_config('app.session_id', ${session.sessionId}, true)`);
    const [row] = await context.tx.execute<{ level: AdminLevel | null }>(
      sql`select app.my_admin_level() as level`,
    );
    if (!row?.level) throw new NotFoundError();
    await context.tx.execute(sql`select set_config('app.two_step', 'on', true)`);
    return fn({ ...context, level: row.level });
  });
}

/**
 * Runs `fn` in a transaction with no user and no business: nothing in our tables is
 * visible. For security definer functions that serve signed-out visitors, such as
 * the invite page.
 */
export async function withGuest<T>(fn: (context: { tx: Transaction }) => Promise<T>) {
  return inTransaction(async (tx) => fn({ tx }));
}

export type StoreContext = { tx: Transaction; storeId: string };

/**
 * Who asks to see a store before it opens (decision 0032). Both ids come from the verified
 * session, never from the request; `sessionId` is null without two-step sign-in, which only
 * platform admins need.
 */
export type StoreViewer = { userId: string; sessionId: string | null };

async function enterStore(tx: Transaction, slug: string, viewer?: StoreViewer): Promise<string> {
  const normalized = slug.toLowerCase();
  if (!isStoreSlug(normalized)) throw new NotFoundError();
  if (viewer) {
    if (!uuidPattern.test(viewer.userId)) throw new NotFoundError();
    await tx.execute(
      sql`select set_config('app.preview_user_id', ${viewer.userId}, true),
        set_config('app.session_id', ${viewer.sessionId ?? ""}, true)`,
    );
  }
  const rows = await tx.execute<{ id: string | null }>(
    viewer
      ? sql`select app.preview_store_id(${normalized}) as id`
      : sql`select app.store_id_for_slug(${normalized}) as id`,
  );
  const storeId = rows[0]?.id;
  if (!storeId) throw new NotFoundError();
  await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
  return storeId;
}

/** True when the slug names an open store of an active business, or one `viewer` may see. */
export async function storeIsOpen(slug: string, viewer?: StoreViewer): Promise<boolean> {
  try {
    return await withStore(slug, async () => true, viewer);
  } catch (error) {
    if (error instanceof NotFoundError) return false;
    throw error;
  }
}

/**
 * Runs `fn` for a guest reading a store (docs/decisions/0009-storefront-read-path.md),
 * in a read-only transaction. The slug must name an open store, or one that `viewer` may
 * preview (its team, or an admin while it waits for approval); otherwise NotFoundError. Only the store policies match inside: its categories with active
 * products, its active products and their variants. The business itself is read
 * through `app.store_profile()`, which returns public fields only.
 */
export async function withStore<T>(
  slug: string,
  fn: (context: StoreContext) => Promise<T>,
  viewer?: StoreViewer,
) {
  if (slug.length > 60) throw new NotFoundError();
  return inTransaction(async (tx) => {
    await tx.execute(sql`set transaction read only`);
    const storeId = await enterStore(tx, slug, viewer);
    return fn({ tx, storeId });
  });
}

export type StoreEvent =
  | { sessionId: string; kind: "visit" | "checkout_started" }
  | { sessionId: string; kind: "product_view" | "add_to_cart"; productId: string };

/**
 * Records one anonymous analytics event for an active store. The database checks the
 * store and product and picks the id and time. Returns false when it does not qualify. With a
 * `viewer` only a demo of theirs counts it (decision 0045); a preview never does.
 */
export async function recordStoreEvent(
  slug: string,
  event: StoreEvent,
  viewer?: StoreViewer,
): Promise<boolean> {
  if (slug.length > 60 || !uuidPattern.test(event.sessionId)) return false;
  const productId = "productId" in event ? event.productId : null;
  if (productId !== null && !uuidPattern.test(productId)) return false;
  return inTransaction(async (tx) => {
    try {
      await enterStore(tx, slug, viewer);
    } catch (error) {
      if (error instanceof NotFoundError) return false;
      throw error;
    }
    const rows = await tx.execute<{ recorded: boolean }>(
      sql`select app.record_store_event(${event.sessionId}::uuid, ${event.kind}, ${productId}::uuid) as recorded`,
    );
    return rows[0]?.recorded === true;
  });
}
