"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { saveOrderEmailSetting } from "./notifications";

// The new-order email setting. Owners only: settings are owner work (docs/glossary.md).

export type NotificationsResult = { ok: true } | { ok: false; error: string };

const input = z.object({ slug: z.string().min(1).max(60), orderEmail: z.boolean() });

export async function saveOrderEmailAction(
  slug: unknown,
  orderEmail: unknown,
): Promise<NotificationsResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/settings`);
  const parsed = input.safeParse({ slug, orderEmail });
  if (!parsed.success) return { ok: false, error: "The setting was not saved. Reload the page." };
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsed.data.slug && item.status === "active",
  );
  try {
    if (!business) throw new NotFoundError();
    await saveOrderEmailSetting(business.id, user.id, parsed.data.orderEmail);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can change this setting." };
    }
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    console.error("saveOrderEmailAction failed", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return { ok: false, error: "The setting was not saved. Try again." };
  }
  revalidatePath(`/w/${business.slug}/settings`);
  return { ok: true };
}
