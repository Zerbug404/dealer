import { notFound } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { waitingItems } from "@/lib/needs-action";
import { countOpenBills } from "@/modules/billing/bills-list";
import { countPendingOrders } from "@/modules/orders/orders-list";
import { countOpenTradeRequests } from "@/modules/pricing/trade-requests";
import { getBusinessDetails, getMyProfile, listMyBusinesses } from "@/modules/accounts/businesses";

const loadMemberships = cache((userId: string) => listMyBusinesses(userId));

/**
 * The business in the URL when it is suspended and the signed-in person is a member,
 * with an active business they can open instead; otherwise null. The layout shows a
 * notice in place of every page.
 */
export const loadSuspension = cache(async (slug: string) => {
  const user = await requireUser(`/w/${encodeURIComponent(slug)}`);
  const memberships = await loadMemberships(user.id);
  const membership = memberships.find((item) => item.slug === slug);
  if (membership?.status !== "suspended") return null;
  const other = memberships.find((item) => item.status === "active");
  return {
    name: membership.name,
    otherBusiness: other ? { slug: other.slug, name: other.name } : null,
  };
});

/**
 * The signed-in person, their businesses and the one in the URL, loaded once per
 * request and shared by the layout and the page. Anyone who is not a member, or
 * a suspended business, gets the 404 page (the layout replaces it with a notice for
 * members of a suspended one).
 */
export const loadWorkspace = cache(async (slug: string) => {
  const user = await requireUser(`/w/${encodeURIComponent(slug)}`);
  const [memberships, profile] = await Promise.all([
    loadMemberships(user.id),
    getMyProfile(user.id),
  ]);
  const businesses = memberships.filter((item) => item.status === "active");
  const membership = businesses.find((item) => item.slug === slug);
  if (!membership) notFound();
  const business = await getBusinessDetails(membership.id, user.id);
  return {
    user: {
      id: user.id,
      email: profile?.email ?? user.email,
      name: profile?.name || user.email,
      avatarUrl: profile?.avatarUrl ?? null,
    },
    role: membership.role,
    business: {
      id: membership.id,
      storeState: membership.storeState,
      demo: membership.demo,
      ...business,
    },
    businesses: businesses.map(({ slug, name, demo }) => ({ slug, name, demo })),
  };
});

/**
 * As `loadWorkspace`, for the pages about selling. They do not exist for a business that
 * only buys (decision 0032).
 */
export async function loadSellerWorkspace(slug: string) {
  const workspace = await loadWorkspace(slug);
  if (workspace.business.storeState === "none") notFound();
  return workspace;
}

export type Workspace = Awaited<ReturnType<typeof loadWorkspace>>;

/** What is waiting on the business, shared by the sidebar, the bell and the Overview. */
export const loadWaiting = cache(async (slug: string) => {
  const { user, role, business } = await loadWorkspace(slug);
  // Nothing waits on a business that only buys.
  if (business.storeState === "none") return { pendingOrders: 0, tradeRequests: 0, items: [] };
  const [pendingOrders, tradeRequests, bills] = await Promise.all([
    countPendingOrders(business.id, user.id),
    role === "owner" ? countOpenTradeRequests(business.id, user.id) : 0,
    countOpenBills(business.id, user.id),
  ]);
  return {
    pendingOrders,
    tradeRequests,
    items: waitingItems(`/w/${business.slug}`, {
      pendingOrders,
      tradeRequests,
      unpaidBills: bills.unpaid,
      partPaidBills: bills.partPaid,
    }),
  };
});
