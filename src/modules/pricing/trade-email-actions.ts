"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { logFailure } from "@/lib/log-failure";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { saveTradeEmailSetting } from "./trade-request-email";

// The trade request email setting. Owners only: settings are owner work (docs/glossary.md).

export type TradeEmailResult = { ok: true } | { ok: false; error: string };

const input = z.object({ slug: z.string().min(1).max(60), requestEmail: z.boolean() });

export async function saveTradeEmailAction(
  slug: unknown,
  requestEmail: unknown,
): Promise<TradeEmailResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/settings`);
  const parsed = input.safeParse({ slug, requestEmail });
  if (!parsed.success) return { ok: false, error: "The setting was not saved. Reload the page." };
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsed.data.slug && item.status === "active",
  );
  try {
    if (!business) throw new NotFoundError();
    await saveTradeEmailSetting(business.id, user.id, parsed.data.requestEmail);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can change this setting." };
    }
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    logFailure("saveTradeEmailAction failed", error);
    return { ok: false, error: "The setting was not saved. Try again." };
  }
  revalidatePath(`/w/${business.slug}/settings`, "layout");
  return { ok: true };
}
