"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { saveCheckoutSettings } from "./checkout";
import { checkoutSettingsInput } from "./checkout-settings";

// Checkout settings (M4 ticket 3). Owners only: settings are owner work (glossary).

export type CheckoutSettingsResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      field?: "orderPrefix" | "pickup" | "deliveryFee" | "freeDeliveryOver" | "messageTemplate";
    };

/** Saves the checkout settings for the business at `slug`. */
export async function saveCheckoutSettingsAction(
  slug: string,
  input: unknown,
): Promise<CheckoutSettingsResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/checkout`);
  const parsedSlug = z.string().min(1).max(60).safeParse(slug);
  if (!parsedSlug.success) return { ok: false, error: "This business was not found." };
  const parsed = checkoutSettingsInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0];
    return {
      ok: false,
      error: issue?.message ?? "Check the settings.",
      field:
        field === "orderPrefix" ||
        field === "pickup" ||
        field === "deliveryFee" ||
        field === "freeDeliveryOver" ||
        field === "messageTemplate"
          ? field
          : undefined,
    };
  }
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsedSlug.data && item.status === "active",
  );
  try {
    if (!business) throw new NotFoundError();
    await saveCheckoutSettings(business.id, user.id, parsed.data);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can change checkout settings." };
    }
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    console.error("saveCheckoutSettingsAction failed", {
      name: error instanceof Error ? error.name : typeof error,
      code: (cause as { code?: string } | undefined)?.code,
    });
    return { ok: false, error: "The checkout settings were not saved. Try again." };
  }
  revalidatePath(`/w/${business.slug}`, "layout");
  return { ok: true };
}
