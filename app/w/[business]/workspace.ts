import { notFound } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { getBusinessDetails, getMyProfile, listMyBusinesses } from "@/modules/accounts/businesses";

/**
 * The signed-in person, their businesses and the one in the URL, loaded once per
 * request and shared by the layout and the page. Anyone who is not a member, or
 * a suspended business, gets the 404 page.
 */
export const loadWorkspace = cache(async (slug: string) => {
  const user = await requireUser(`/w/${encodeURIComponent(slug)}`);
  const [memberships, profile] = await Promise.all([
    listMyBusinesses(user.id),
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
    business: { id: membership.id, ...business },
    businesses: businesses.map(({ slug, name }) => ({ slug, name })),
  };
});

export type Workspace = Awaited<ReturnType<typeof loadWorkspace>>;
