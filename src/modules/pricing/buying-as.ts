import { cookies } from "next/headers";
import { listMyBusinesses, type MyBusiness } from "@/modules/accounts/businesses";

// "Buying as": which of the signed-in person's businesses they act for in other
// businesses' stores (docs/specs/M3-pricing.md). The cookie only remembers a
// choice. It is never trusted: the choice is checked against the person's own
// businesses here, and every database function checks membership again.

export const buyingAsCookie = "dealer-buying-as";

/**
 * The person's active businesses that can buy at a store (all but the store
 * itself), and whether they are a member of the store's own business.
 */
export async function buyerBusinessesFor(userId: string, storeId: string) {
  const mine = await listMyBusinesses(userId);
  return {
    candidates: mine.filter((business) => business.status === "active" && business.id !== storeId),
    ownStore: mine.some((business) => business.id === storeId),
  };
}

/** The remembered business when it is still one of `candidates`, else the first. */
export function pickBuyer<T extends Pick<MyBusiness, "id">>(
  candidates: T[],
  remembered: string | undefined,
): T | null {
  return candidates.find((business) => business.id === remembered) ?? candidates[0] ?? null;
}

export async function rememberedBuyer(): Promise<string | undefined> {
  return (await cookies()).get(buyingAsCookie)?.value;
}

/** Remembers the choice. Call only from a server action, after checking membership. */
export async function rememberBuyer(businessId: string) {
  (await cookies()).set(buyingAsCookie, businessId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
}
