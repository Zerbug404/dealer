import { cookies } from "next/headers";
import { listMyBusinesses, type MyBusiness } from "@/modules/accounts/businesses";

// "Buying as": which of the signed-in person's businesses they act for in other
// businesses' stores (docs/specs/M3-pricing.md). The cookie only remembers a
// choice. It is never trusted: the choice is checked against the person's own
// businesses here, and every database function checks membership again.

export const buyingAsCookie = "dealer-buying-as";
/** "trade" or "retail": which customer a person plays in their demo stores (decision 0045). */
export const demoBuyerCookie = "dealer-demo-buyer";

/**
 * The person's active businesses that can buy at a store (all but the store
 * itself), and whether they are a member of the store's own business.
 */
export async function buyerBusinessesFor(userId: string, storeId: string) {
  const mine = await listMyBusinesses(userId);
  if (mine.some((business) => business.id === storeId && business.demo)) {
    // In their own demo store a person plays its customer: a retail one, or the example shop.
    const trade = (await cookies()).get(demoBuyerCookie)?.value === "trade";
    return {
      candidates: trade
        ? mine.filter((business) => business.demo && business.storeState === "none")
        : [],
      ownStore: false,
    };
  }
  return {
    candidates: mine.filter(
      (business) => business.status === "active" && business.id !== storeId && !business.demo,
    ),
    ownStore: mine.some((business) => business.id === storeId),
  };
}

/**
 * Which of `candidates` the person buys as: the remembered one, or their only one. With
 * several and none remembered, nobody: `mustChoose` says the person has to pick first,
 * because an order can never move to another buyer afterwards (decision 0033). With no
 * candidates the person buys for themselves.
 */
export function resolveBuyer<T extends Pick<MyBusiness, "id">>(
  candidates: T[],
  remembered: string | undefined,
): { buyer: T | null; mustChoose: boolean } {
  const buyer =
    candidates.find((business) => business.id === remembered) ??
    (candidates.length === 1 ? candidates[0]! : null);
  return { buyer, mustChoose: buyer === null && candidates.length > 1 };
}

/** Who the signed-in person buys as at a store, checked against their businesses now. */
export async function buyingAt(userId: string, storeId: string) {
  const [{ candidates, ownStore }, remembered] = await Promise.all([
    buyerBusinessesFor(userId, storeId),
    rememberedBuyer(),
  ]);
  return { candidates, ownStore, ...resolveBuyer(candidates, remembered) };
}

/** What store pages show about who an order is for. Null `current` with businesses: not chosen. */
export type BuyingChoice = {
  businesses: { id: string; name: string }[];
  current: { id: string; name: string } | null;
};

export function buyingChoice({
  candidates,
  buyer,
}: Pick<Awaited<ReturnType<typeof buyingAt>>, "candidates" | "buyer">): BuyingChoice {
  return {
    businesses: candidates.map(({ id, name }) => ({ id, name })),
    current: buyer ? { id: buyer.id, name: buyer.name } : null,
  };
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
