"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { approveTradeRequest, declineTradeRequest, UnknownTradeListError } from "./trade-requests";

// Server actions for the Trade requests page. Owners only (docs/glossary.md).

export type TradeDecisionResult = { ok: true } | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);
const gone = {
  ok: false as const,
  error: "This request was already answered or withdrawn.",
};

async function start(slug: unknown) {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/trade-requests`);
  const parsed = slugInput.safeParse(slug);
  const business = parsed.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsed.data && item.status === "active",
      )
    : undefined;
  return { user, business: business ?? null };
}

function failed(error: unknown, where: string): TradeDecisionResult {
  if (error instanceof ForbiddenError) {
    return { ok: false, error: "Only an owner can answer trade requests." };
  }
  if (error instanceof UnknownTradeListError) {
    return {
      ok: false,
      error: "Choose one of your price lists.",
    };
  }
  if (error instanceof NotFoundError) return gone;
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
  return { ok: false, error: "The request was not answered. Try again." };
}

function refresh(slug: string) {
  // The layout shows the open request count in the sidebar.
  revalidatePath(`/w/${slug}`, "layout");
}

/** Approves a request with one of the business's price lists besides Retail. */
export async function approveTradeRequestAction(
  slug: string,
  requestId: string,
  priceListId: string,
): Promise<TradeDecisionResult> {
  const { user, business } = await start(slug);
  if (!business) return { ok: false, error: "This business was not found." };
  const id = z.uuid().safeParse(requestId);
  if (!id.success) return gone;
  const list = z.uuid().safeParse(priceListId);
  if (!list.success) return failed(new UnknownTradeListError(), "approveTradeRequestAction");
  try {
    await approveTradeRequest(business.id, user.id, id.data, list.data);
  } catch (error) {
    return failed(error, "approveTradeRequestAction failed");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Declines a request. The buyer may ask again 7 days later. */
export async function declineTradeRequestAction(
  slug: string,
  requestId: string,
): Promise<TradeDecisionResult> {
  const { user, business } = await start(slug);
  if (!business) return { ok: false, error: "This business was not found." };
  const id = z.uuid().safeParse(requestId);
  if (!id.success) return gone;
  try {
    await declineTradeRequest(business.id, user.id, id.data);
  } catch (error) {
    return failed(error, "declineTradeRequestAction failed");
  }
  refresh(business.slug);
  return { ok: true };
}
