// Records storefront visits, product views (M2 ticket 8) and adds to cart (M4). Writes only through
// recordStoreEvent, which runs app.record_store_event() in the store context.
import { randomUUID } from "node:crypto";
import { demoKind } from "@/lib/demo";
import { recordStoreEvent, storeIsOpen, type StoreViewer } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";

export type BeaconVisit = {
  slug: string;
  /** The session from the cookie, or null when there is none yet (a new visit). */
  sessionId: string | null;
  productId: string | null;
  /** A cart or checkout action rather than a page shown. */
  action?: "add_to_cart" | "checkout_started";
  /** The signed-in person, if any. Members of the store's own business are not counted. */
  userId: string | null;
};

/** The person as the viewer of a demo store, which opens only for them; undefined otherwise. */
export function demoViewer(slug: string, userId: string | null): StoreViewer | undefined {
  return userId && demoKind(slug) === "copy" ? { userId, sessionId: null } : undefined;
}

/**
 * Counts one page shown in a store: a visit when the session is new, and a
 * product view on a product page. Returns the session id to keep in the cookie,
 * or null when nothing was counted (the store is not available, or the person
 * works for it).
 */
export async function recordStorePage(visit: BeaconVisit): Promise<string | null> {
  const slug = visit.slug.toLowerCase();
  // In their own demo a person plays the customer, so their visits count there.
  const viewer = demoViewer(slug, visit.userId);
  if (visit.userId && !viewer) {
    const memberships = await listMyBusinesses(visit.userId);
    if (memberships.some((business) => business.slug === slug)) return null;
  }
  let sessionId = visit.sessionId;
  if (visit.action) {
    // Counted only within a visit already counted, so it never starts one.
    if (!sessionId) return null;
    let recorded = false;
    if (visit.action === "checkout_started") {
      recorded = await recordStoreEvent(slug, { sessionId, kind: "checkout_started" }, viewer);
    } else if (visit.productId) {
      recorded = await recordStoreEvent(
        slug,
        { sessionId, kind: "add_to_cart", productId: visit.productId },
        viewer,
      );
    }
    return recorded ? sessionId : null;
  }
  if (sessionId) {
    // An existing session is only refreshed for a store that is open now, so the
    // route never sets a cookie for an unknown or suspended store.
    if (!(await storeIsOpen(slug, viewer))) return null;
  } else {
    sessionId = randomUUID();
    const recorded = await recordStoreEvent(slug, { sessionId, kind: "visit" }, viewer);
    if (!recorded) return null;
  }
  if (visit.productId) {
    await recordStoreEvent(
      slug,
      { sessionId, kind: "product_view", productId: visit.productId },
      viewer,
    );
  }
  return sessionId;
}
