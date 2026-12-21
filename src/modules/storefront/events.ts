// Records storefront visits and product views (M2 ticket 8). Writes only through
// recordStoreEvent, which runs app.record_store_event() in the store context.
import { randomUUID } from "node:crypto";
import { recordStoreEvent } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";

export type BeaconVisit = {
  slug: string;
  /** The session from the cookie, or null when there is none yet (a new visit). */
  sessionId: string | null;
  productId: string | null;
  /** The signed-in person, if any. Members of the store's own business are not counted. */
  userId: string | null;
};

/**
 * Counts one page shown in a store: a visit when the session is new, and a
 * product view on a product page. Returns the session id to keep in the cookie,
 * or null when nothing was counted (the store is not available, or the person
 * works for it).
 */
export async function recordStorePage(visit: BeaconVisit): Promise<string | null> {
  const slug = visit.slug.toLowerCase();
  if (visit.userId) {
    const memberships = await listMyBusinesses(visit.userId);
    if (memberships.some((business) => business.slug === slug)) return null;
  }
  let sessionId = visit.sessionId;
  if (!sessionId) {
    sessionId = randomUUID();
    const recorded = await recordStoreEvent(slug, { sessionId, kind: "visit" });
    if (!recorded) return null;
  }
  if (visit.productId) {
    await recordStoreEvent(slug, {
      sessionId,
      kind: "product_view",
      productId: visit.productId,
    });
  }
  return sessionId;
}
