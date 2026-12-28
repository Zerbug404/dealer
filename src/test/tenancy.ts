import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Transaction } from "@/lib/db";
import { withBusiness, withGuest, type BusinessContext } from "@/lib/tenancy";
import type { Role, StoreState } from "@/modules/accounts/schema";

// Shared helpers for cross-business tests (.claude/skills/tenant-isolation-tests).
// Setup data is written with the owner connection, which RLS does not restrict.

let adminClient: postgres.Sql | undefined;

/** Owner connection for test setup and for checking rows behind the app's back. */
export function admin() {
  adminClient ??= postgres(process.env.DATABASE_ADMIN_URL!, { max: 2, onnotice: () => {} });
  return drizzle(adminClient);
}

/** A person who has signed in: an Auth user, which the trigger copies into `users`. */
export async function createUser(name = "Test user") {
  const id = randomUUID();
  await admin().execute(
    sql`insert into auth.users (id, email, raw_user_meta_data)
        values (${id}, ${`${id}@example.test`}, ${JSON.stringify({ full_name: name })}::jsonb)`,
  );
  await admin().execute(
    sql`insert into auth.identities (user_id, provider, identity_data)
        values (${id}, 'google', ${JSON.stringify({ email: `${id}@example.test`, email_verified: true })}::jsonb)`,
  );
  return { id, name };
}

/** Invites the person's Google account to set up one store (migration 0030). */
export async function inviteSeller(userId: string) {
  await admin().execute(
    sql`insert into seller_invitations (email, invited_by)
        values (${`${userId}@example.test`}, ${userId})`,
  );
}

/**
 * Makes the person a platform admin with one approved authenticator, as decision 0014
 * describes, and gives a session that used it.
 */
export async function makeAdmin(userId: string, level: "super" | "restricted" = "super") {
  const [session] = await admin().execute<{ id: string }>(sql`
    with factor as (
      insert into auth.mfa_factors (user_id, status) values (${userId}, 'verified') returning id
    ), added as (
      insert into platform_admins (user_id, level, authenticator_id)
      select ${userId}, ${level}, id from factor
    )
    insert into auth.sessions (user_id, aal, factor_id)
    select ${userId}, 'aal2', id from factor returning id`);
  return { id: userId, email: "", sessionId: session!.id, twoStep: true };
}

/** A business with one member (an owner unless `role` says otherwise) and an open store. */
export async function createBusiness({
  role = "owner" as Role,
  name = "Test business",
  storeState = "open" as StoreState,
} = {}) {
  const user = await createUser(`${name} ${role}`);
  const slug = `t-${randomUUID().slice(0, 8)}`;
  const [row] = await admin().execute<{ id: string }>(
    sql`insert into businesses (slug, name, business_type, store_state)
        values (${slug}, ${name}, 'wholesaler', ${storeState}) returning id`,
  );
  const businessId = row!.id;
  await admin().execute(
    sql`insert into memberships (business_id, user_id, role) values (${businessId}, ${user.id}, ${role})`,
  );
  return { businessId, slug, userId: user.id };
}

export async function addMember(businessId: string, role: Role) {
  const user = await createUser(`Member ${role}`);
  await admin().execute(
    sql`insert into memberships (business_id, user_id, role) values (${businessId}, ${user.id}, ${role})`,
  );
  return user.id;
}

/** Runs `fn` as a member of the business, through `withBusiness`. */
export function asMember<T>(
  business: { businessId: string; userId: string },
  fn: (context: BusinessContext) => Promise<T>,
) {
  return withBusiness(business.businessId, business.userId, fn);
}

/** Runs `fn` as the app role with no business or user set. */
export function asGuest<T>(fn: (tx: Transaction) => Promise<T>) {
  return withGuest(({ tx }) => fn(tx));
}

/** Expects a database error whose Postgres message matches, e.g. /permission denied/. */
export async function expectDatabaseError(promise: Promise<unknown>, pattern: RegExp) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof Error)) throw new Error("Expected a database error, but the query ran");
  const message = error.cause instanceof Error ? error.cause.message : error.message;
  if (!pattern.test(message)) throw new Error(`Expected ${pattern}, got: ${message}`);
}

/** Gives a product its first photo, or adds a product with one. Returns the photo's path. */
export async function addProductPhoto(businessId: string, productId?: string) {
  const product = productId ?? randomUUID();
  const path = `${businessId}/${product}/${randomUUID()}.webp`;
  await admin().execute(
    productId
      ? sql`update products set images = array[${path}] where id = ${product}`
      : sql`insert into products (id, business_id, name, images)
          values (${product}, ${businessId}, 'Kettle', array[${path}])`,
  );
  return path;
}
