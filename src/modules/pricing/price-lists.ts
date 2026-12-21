import { and, asc, desc, eq, sql } from "drizzle-orm";
import { NotFoundError, withBusiness } from "@/lib/tenancy";
import { maxPriceLists, type PriceListValues } from "./input";
import { priceLists, tradeAccess } from "./schema";

// Price lists (M3 ticket 3): Retail first, then the owner's own lists. Anyone in the
// business can read them (staff enter prices in the product form); only owners
// create, edit and delete, and Retail never changes (migration 0012 enforces both).

export type PriceListRow = {
  id: string;
  name: string;
  label: string;
  isRetail: boolean;
  showRetailStrike: boolean;
  percentOffBp: number | null;
  /** How many variants have an entered price in this list. */
  enteredPrices: number;
  /** Creation order among the lists other than Retail (0 first), for badge colours. */
  position: number;
};

/** Another list of this business already has this name (letter case ignored). */
export class PriceListNameTakenError extends Error {
  constructor() {
    super("Price list name taken");
    this.name = "PriceListNameTakenError";
  }
}

/** Approved buyers still use the list, so it cannot be deleted yet. */
export class PriceListInUseError extends Error {
  constructor(readonly buyers: number) {
    super("Price list in use");
    this.name = "PriceListInUseError";
  }
}

/** The business already has the most price lists allowed. */
export class PriceListLimitError extends Error {
  constructor() {
    super("Price list limit reached");
    this.name = "PriceListLimitError";
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isNameClash(error: unknown): boolean {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const details = cause as { code?: string; constraint_name?: string } | undefined;
  return details?.code === "23505" && details.constraint_name === "price_lists_name_idx";
}

/** The business's price lists: Retail first, then the others by name. */
export function listPriceLists(businessId: string, userId: string): Promise<PriceListRow[]> {
  return withBusiness(businessId, userId, ({ tx }) =>
    tx
      .select({
        id: priceLists.id,
        name: priceLists.name,
        label: priceLists.label,
        isRetail: priceLists.isRetail,
        showRetailStrike: priceLists.showRetailStrike,
        percentOffBp: priceLists.percentOffBp,
        enteredPrices: sql<number>`(
          select count(*)::int from prices p
          where p.business_id = price_lists.business_id and p.price_list_id = price_lists.id
        )`,
        position: sql<number>`(row_number() over (
          partition by ${priceLists.isRetail}
          order by ${priceLists.createdAt}, ${priceLists.id}
        ) - 1)::int`,
      })
      .from(priceLists)
      .where(eq(priceLists.businessId, businessId))
      .orderBy(desc(priceLists.isRetail), asc(sql`lower(${priceLists.name})`)),
  );
}

/** True when the business has a price list besides Retail (Overview setup step). */
export async function hasTradePriceList(businessId: string, userId: string): Promise<boolean> {
  const rows = await withBusiness(businessId, userId, ({ tx }) =>
    tx
      .select({ id: priceLists.id })
      .from(priceLists)
      .where(and(eq(priceLists.businessId, businessId), eq(priceLists.isRetail, false)))
      .limit(1),
  );
  return rows.length > 0;
}

/** Adds a price list. Owners only: staff get ForbiddenError. Returns its id. */
export function createPriceList(
  businessId: string,
  userId: string,
  values: PriceListValues,
): Promise<string> {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      // Serialise list changes for this business so the limit holds.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('price_lists:' || ${businessId}))`,
      );
      const [stats] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(priceLists)
        .where(and(eq(priceLists.businessId, businessId), eq(priceLists.isRetail, false)));
      if ((stats?.count ?? 0) >= maxPriceLists) throw new PriceListLimitError();
      try {
        const [row] = await tx
          .insert(priceLists)
          .values({ businessId, ...values })
          .returning({ id: priceLists.id });
        return row!.id;
      } catch (error) {
        if (isNameClash(error)) throw new PriceListNameTakenError();
        throw error;
      }
    },
    { requireRole: "owner" },
  );
}

/** Saves a list's name, label and rule. Retail and other businesses' lists are not found. */
export function updatePriceList(
  businessId: string,
  userId: string,
  priceListId: string,
  values: PriceListValues,
): Promise<void> {
  if (!uuidPattern.test(priceListId)) return Promise.reject(new NotFoundError());
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      try {
        const rows = await tx
          .update(priceLists)
          .set(values)
          .where(
            and(
              eq(priceLists.businessId, businessId),
              eq(priceLists.id, priceListId),
              eq(priceLists.isRetail, false),
            ),
          )
          .returning({ id: priceLists.id });
        if (rows.length === 0) throw new NotFoundError();
      } catch (error) {
        if (isNameClash(error)) throw new PriceListNameTakenError();
        throw error;
      }
    },
    { requireRole: "owner" },
  );
}

/**
 * Deletes a list and its entered prices. Retail and other businesses' lists are not
 * found. From ticket 8, a list that approved buyers use cannot be deleted (the
 * trade access foreign key restricts it).
 */
export function deletePriceList(
  businessId: string,
  userId: string,
  priceListId: string,
): Promise<void> {
  if (!uuidPattern.test(priceListId)) return Promise.reject(new NotFoundError());
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      // Lock the list first: approving a request locks it for share, so no buyer can
      // be moved onto it between the count and the delete.
      const [list] = await tx
        .select({ id: priceLists.id })
        .from(priceLists)
        .where(
          and(
            eq(priceLists.businessId, businessId),
            eq(priceLists.id, priceListId),
            eq(priceLists.isRetail, false),
          ),
        )
        .for("update");
      if (!list) throw new NotFoundError();
      const [use] = await tx
        .select({ buyers: sql<number>`count(*)::int` })
        .from(tradeAccess)
        .where(
          and(eq(tradeAccess.businessId, businessId), eq(tradeAccess.priceListId, priceListId)),
        );
      if (use && use.buyers > 0) throw new PriceListInUseError(use.buyers);
      const rows = await tx
        .delete(priceLists)
        .where(
          and(
            eq(priceLists.businessId, businessId),
            eq(priceLists.id, priceListId),
            eq(priceLists.isRetail, false),
          ),
        )
        .returning({ id: priceLists.id });
      if (rows.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}
