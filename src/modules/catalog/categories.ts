import { and, asc, eq, sql } from "drizzle-orm";
import { type BusinessContext, NotFoundError, withBusiness } from "@/lib/tenancy";
import { slugify } from "./rules";
import { categories } from "./schema";

// Categories: list with product counts, add, rename, reorder and delete.
// Deleting a category keeps its products; they move to "No category"
// (the foreign key sets category_id to null).

export const maxCategories = 200;
export const maxCategoryNameLength = 80;

export type CategoryRow = { id: string; name: string; productCount: number };

/** Another category of this business already has this name (letter case ignored). */
export class CategoryNameTakenError extends Error {
  constructor() {
    super("Category name taken");
    this.name = "CategoryNameTakenError";
  }
}

/** The business already has the most categories allowed. */
export class CategoryLimitError extends Error {
  constructor() {
    super("Category limit reached");
    this.name = "CategoryLimitError";
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isNameClash(error: unknown): boolean {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const details = cause as { code?: string; constraint_name?: string } | undefined;
  return details?.code === "23505" && details.constraint_name === "categories_name_idx";
}

/** Categories in display order with the number of products in each. */
export function listCategories(businessId: string, userId: string): Promise<CategoryRow[]> {
  return withBusiness(businessId, userId, ({ tx }) =>
    tx
      .select({
        id: categories.id,
        name: categories.name,
        productCount: sql<number>`(
          select count(*)::int from products p
          where p.business_id = categories.business_id and p.category_id = categories.id
        )`,
      })
      .from(categories)
      .where(eq(categories.businessId, businessId))
      .orderBy(asc(categories.position), asc(categories.name)),
  );
}

/** A slug for the name that no other category of this business uses. */
async function freeSlug(
  tx: BusinessContext["tx"],
  businessId: string,
  name: string,
  exceptId: string | null,
): Promise<string> {
  const base = slugify(name, 72);
  const rows = await tx
    .select({ id: categories.id, slug: categories.slug })
    .from(categories)
    .where(
      and(
        eq(categories.businessId, businessId),
        sql`(${categories.slug} = ${base} or ${categories.slug} like ${base + "-%"})`,
      ),
    );
  const taken = new Set(rows.filter((row) => row.id !== exceptId).map((row) => row.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const slug = `${base}-${n}`;
    if (!taken.has(slug)) return slug;
  }
}

/** Adds a category at the end of the list and returns its id. */
export function createCategory(businessId: string, userId: string, name: string): Promise<string> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    // Serialise category changes for this business so counts and slugs stay correct.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('categories:' || ${businessId}))`);
    const [stats] = await tx
      .select({
        count: sql<number>`count(*)::int`,
        last: sql<number>`coalesce(max(${categories.position}), -1)::int`,
      })
      .from(categories)
      .where(eq(categories.businessId, businessId));
    if ((stats?.count ?? 0) >= maxCategories) throw new CategoryLimitError();
    const slug = await freeSlug(tx, businessId, name, null);
    try {
      const [row] = await tx
        .insert(categories)
        .values({ businessId, name, slug, position: (stats?.last ?? -1) + 1 })
        .returning({ id: categories.id });
      return row!.id;
    } catch (error) {
      if (isNameClash(error)) throw new CategoryNameTakenError();
      throw error;
    }
  });
}

/** Renames a category of this business. */
export function renameCategory(
  businessId: string,
  userId: string,
  categoryId: string,
  name: string,
): Promise<void> {
  if (!uuidPattern.test(categoryId)) return Promise.reject(new NotFoundError());
  return withBusiness(businessId, userId, async ({ tx }) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('categories:' || ${businessId}))`);
    const slug = await freeSlug(tx, businessId, name, categoryId);
    try {
      const updated = await tx
        .update(categories)
        .set({ name, slug })
        .where(and(eq(categories.businessId, businessId), eq(categories.id, categoryId)))
        .returning({ id: categories.id });
      if (updated.length === 0) throw new NotFoundError();
    } catch (error) {
      if (isNameClash(error)) throw new CategoryNameTakenError();
      throw error;
    }
  });
}

/** Moves a category one place up or down and renumbers the list from 0. */
export function moveCategory(
  businessId: string,
  userId: string,
  categoryId: string,
  direction: "up" | "down",
): Promise<void> {
  if (!uuidPattern.test(categoryId)) return Promise.reject(new NotFoundError());
  return withBusiness(businessId, userId, async ({ tx }) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('categories:' || ${businessId}))`);
    const rows = await tx
      .select({ id: categories.id, position: categories.position })
      .from(categories)
      .where(eq(categories.businessId, businessId))
      .orderBy(asc(categories.position), asc(categories.name));
    const from = rows.findIndex((row) => row.id === categoryId);
    if (from === -1) throw new NotFoundError();
    const to = direction === "up" ? from - 1 : from + 1;
    if (to < 0 || to >= rows.length) return;
    const order = rows.slice();
    [order[from], order[to]] = [order[to]!, order[from]!];
    for (const [position, row] of order.entries()) {
      if (row.position === position) continue;
      await tx
        .update(categories)
        .set({ position })
        .where(and(eq(categories.businessId, businessId), eq(categories.id, row.id)));
    }
  });
}

/** Deletes a category; its products stay and have no category. */
export function deleteCategory(
  businessId: string,
  userId: string,
  categoryId: string,
): Promise<void> {
  if (!uuidPattern.test(categoryId)) return Promise.reject(new NotFoundError());
  return withBusiness(businessId, userId, async ({ tx }) => {
    const deleted = await tx
      .delete(categories)
      .where(and(eq(categories.businessId, businessId), eq(categories.id, categoryId)))
      .returning({ id: categories.id });
    if (deleted.length === 0) throw new NotFoundError();
  });
}

/**
 * Category ids for names, created at the end of the list when missing (letter case
 * ignored). Runs inside the caller's transaction. Names past the category limit
 * are left out of the result.
 */
export async function ensureCategories(
  tx: BusinessContext["tx"],
  businessId: string,
  names: string[],
): Promise<Map<string, string>> {
  const wanted = new Map<string, string>();
  for (const name of names) {
    const clean = name.trim().replace(/\s+/g, " ").slice(0, maxCategoryNameLength);
    if (clean && !wanted.has(clean.toLowerCase())) wanted.set(clean.toLowerCase(), clean);
  }
  const ids = new Map<string, string>();
  if (wanted.size === 0) return ids;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('categories:' || ${businessId}))`);
  const rows = await tx
    .select({ id: categories.id, name: categories.name, position: categories.position })
    .from(categories)
    .where(eq(categories.businessId, businessId));
  // Match names the way the unique index does: lower() in Postgres.
  const matches = await tx.execute<{ key: string; id: string }>(sql`
    select k.key, c.id from unnest(${sql.param([...wanted.keys()])}::text[]) as k(key)
    join categories c on c.business_id = ${businessId} and lower(c.name) = lower(k.key)`);
  for (const row of matches) ids.set(row.key, row.id);
  let count = rows.length;
  let position = rows.reduce((last, row) => Math.max(last, row.position), -1);
  for (const [key, name] of wanted) {
    if (ids.has(key)) continue;
    if (count >= maxCategories) break;
    position += 1;
    count += 1;
    const slug = await freeSlug(tx, businessId, name, null);
    const [row] = await tx
      .insert(categories)
      .values({ businessId, name, slug, position })
      .onConflictDoNothing()
      .returning({ id: categories.id });
    if (row) {
      ids.set(key, row.id);
      continue;
    }
    const [existing] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(eq(categories.businessId, businessId), sql`lower(${categories.name}) = lower(${name})`),
      );
    if (existing) ids.set(key, existing.id);
  }
  return ids;
}
