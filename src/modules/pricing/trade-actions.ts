"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { demoKind } from "@/lib/demo";
import { siteOrigin } from "@/lib/site-origin";
import { getStoreProfile } from "@/modules/accounts/store";
import { isStoreSlug, storePath } from "@/lib/store-path";
import { NotFoundError, withStore } from "@/lib/tenancy";
import { buyerBusinessesFor, rememberBuyer } from "./buying-as";
import { maxTradeRequestMessage } from "./rules";
import { requestTradeAccess } from "./trade-access";
import { sendTradeRequestEmail } from "./trade-request-email";

// Server actions for buyers asking a store for trade prices. Any signed-in member
// of the buyer business may ask; the database re-checks membership and limits.

export type TradeRequestState = { error?: string; message?: string };

const requestInput = z.object({
  store: z.string().refine(isStoreSlug),
  buyer: z.uuid(),
  message: z
    .string()
    .trim()
    .max(maxTradeRequestMessage, `Keep the message to ${maxTradeRequestMessage} characters.`),
});

function tradePath(slug: string) {
  return storePath(slug, "/trade");
}

export async function requestTradeAccessAction(
  _previous: TradeRequestState,
  formData: FormData,
): Promise<TradeRequestState> {
  const raw = {
    store: String(formData.get("store") ?? "").toLowerCase(),
    buyer: String(formData.get("buyer") ?? ""),
    message: String(formData.get("message") ?? "").slice(0, maxTradeRequestMessage * 2),
  };
  const user = await requireUser(isStoreSlug(raw.store) ? tradePath(raw.store) : undefined);
  const parsed = requestInput.safeParse(raw);
  if (!parsed.success) {
    const messageIssue = parsed.error.issues.find((issue) => issue.path[0] === "message");
    return {
      error: messageIssue?.message ?? "This request could not be sent. Reload the page.",
      message: raw.message,
    };
  }
  const { store, buyer, message } = parsed.data;
  const origin = await siteOrigin();
  if (!(await storeAsks(store))) {
    return { error: "This store is not taking requests for business pricing now.", message };
  }
  const outcome = await requestTradeAccess(user.id, store, buyer, message || null);
  if (outcome === null) {
    return { error: "This business cannot ask this store for business pricing.", message };
  }
  if (outcome === "limited") {
    return { error: "Too many requests in a short time. Try again later.", message };
  }
  if (outcome === "declined" || outcome === "revoked") {
    // An old form sent during the wait after a decision.
    revalidatePath(`/s/${store}/trade`);
    return { error: "You can ask again 7 days after the store's last answer.", message };
  }
  if (outcome === "requested") {
    // Once the buyer has their answer, so email never delays or fails a request.
    after(() => sendTradeRequestEmail(user.id, store, buyer, origin));
  }
  // The example shop is never remembered: it would replace the choice for real stores.
  if (!demoKind(store)) await rememberBuyer(buyer);
  revalidatePath(`/s/${store}/trade`);
  return {};
}

/**
 * False only when the owner turned requests off. A store that is not open answers true: the
 * database refuses those itself, in the same words as for any store that does not exist.
 */
async function storeAsks(slug: string): Promise<boolean> {
  try {
    const profile = await withStore(slug, getStoreProfile);
    return profile?.storefront.askForPricing ?? true;
  } catch (error) {
    if (error instanceof NotFoundError) return true;
    throw error;
  }
}

const chooseInput = z.object({ store: z.string().refine(isStoreSlug), buyer: z.uuid() });

/** Switches which of the person's businesses they ask and buy as. */
export async function chooseBuyingAsAction(formData: FormData): Promise<void> {
  const parsed = chooseInput.safeParse({
    store: String(formData.get("store") ?? "").toLowerCase(),
    buyer: String(formData.get("buyer") ?? ""),
  });
  if (!parsed.success) redirect("/");
  const { store, buyer } = parsed.data;
  const user = await requireUser(tradePath(store));
  await rememberOwnBusiness(user.id, store, buyer);
  redirect(tradePath(store));
}

/**
 * Chooses which of the person's businesses their orders are for, from the cart or checkout.
 * Setting the cookie renders the page again with the new choice. Not ok when the business
 * is not one they can buy as now; nothing is remembered then.
 */
export async function chooseBuyerAction(input: {
  store: string;
  buyer: string;
}): Promise<{ ok: boolean }> {
  const parsed = chooseInput.safeParse(input);
  if (!parsed.success) return { ok: false };
  const user = await getCurrentUser();
  if (!user) return { ok: false };
  return { ok: await rememberOwnBusiness(user.id, parsed.data.store, parsed.data.buyer) };
}

/** Remembers the business if the person can buy as it at this store now. */
async function rememberOwnBusiness(userId: string, store: string, buyer: string) {
  const storeId = await withStore(store, async ({ storeId }) => storeId).catch((error) => {
    if (error instanceof NotFoundError) return null;
    throw error;
  });
  if (!storeId) return false;
  const { candidates } = await buyerBusinessesFor(userId, storeId);
  if (!candidates.some((business) => business.id === buyer)) return false;
  await rememberBuyer(buyer);
  return true;
}
