"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { logFailure } from "@/lib/log-failure";
import { siteOrigin } from "@/lib/site-origin";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "./businesses";
import { getStoreOpening, requestStoreOpening, sendStoreWaitingEmail } from "./store-opening";

export type OpeningResult = { ok: true } | { ok: false; error: string };

const refusals = {
  whatsapp: "Add your WhatsApp number in Settings first.",
  products: "Add at least one visible product first.",
  limited: "You asked three times today. Try again tomorrow.",
} as const;

/** Asks DEALER to open the store at `slug`. Owners only; the database checks it again. */
export async function requestStoreOpeningAction(slug: string): Promise<OpeningResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}`);
  const parsed = z.string().min(1).max(60).safeParse(slug);
  const business = parsed.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsed.data && item.status === "active",
      )
    : undefined;
  if (!business) return { ok: false, error: "This business was not found." };
  const origin = await siteOrigin();
  try {
    const outcome = await requestStoreOpening(business.id, user.id);
    if (outcome === null) return { ok: false, error: "This business has no store." };
    if (outcome !== "requested" && outcome !== "unchanged") {
      return { ok: false, error: refusals[outcome] };
    }
    if (outcome === "requested") {
      const { requestedAt } = await getStoreOpening(business.id, user.id);
      after(() => sendStoreWaitingEmail(business, requestedAt ?? new Date(), origin));
    }
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can ask to open the store." };
    }
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    logFailure("requestStoreOpeningAction failed", error);
    return { ok: false, error: "Your request was not sent. Try again." };
  }
  revalidatePath(`/w/${business.slug}`, "layout");
  return { ok: true };
}
