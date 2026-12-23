"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { siteOrigin } from "@/lib/site-origin";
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
  const outcome = await requestTradeAccess(user.id, store, buyer, message || null);
  if (outcome === null) {
    return { error: "This business cannot ask this store for trade prices.", message };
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
  await rememberBuyer(buyer);
  revalidatePath(`/s/${store}/trade`);
  return {};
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
  const storeId = await withStore(store, async ({ storeId }) => storeId).catch((error) => {
    if (error instanceof NotFoundError) return null;
    throw error;
  });
  if (!storeId) redirect(tradePath(store));
  const { candidates } = await buyerBusinessesFor(user.id, storeId);
  if (candidates.some((business) => business.id === buyer)) await rememberBuyer(buyer);
  redirect(tradePath(store));
}
