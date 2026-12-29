"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { logFailure } from "@/lib/log-failure";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses, setAskForPricing, updateStorefrontSettings } from "./businesses";
import { storefrontSettingsInput } from "./settings";

// Storefront settings (M2 ticket 6). Owners only: settings are owner work (glossary).

export type StorefrontSettingsResult = { ok: true } | { ok: false; error: string };

/** Saves accent, announcement and home sections for the business at `slug`. */
export async function saveStorefrontSettingsAction(
  slug: string,
  input: unknown,
): Promise<StorefrontSettingsResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/storefront`);
  const parsedSlug = z.string().min(1).max(60).safeParse(slug);
  const parsed = storefrontSettingsInput.safeParse(input);
  if (!parsedSlug.success) return { ok: false, error: "This business was not found." };
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the settings." };
  }
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsedSlug.data && item.status === "active",
  );
  try {
    if (!business) throw new NotFoundError();
    await updateStorefrontSettings(business.id, user.id, parsed.data);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can change the storefront." };
    }
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    logFailure("saveStorefrontSettingsAction failed", error);
    return { ok: false, error: "The storefront was not saved. Try again." };
  }
  revalidatePath(`/w/${business.slug}`, "layout");
  revalidatePath(`/s/${business.slug}`, "layout");
  return { ok: true };
}

/** Turns the store's invitation to ask for business pricing on or off. */
export async function saveAskForPricingAction(
  slug: string,
  on: boolean,
): Promise<StorefrontSettingsResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/trade-requests`);
  const parsed = z
    .object({ slug: z.string().min(1).max(60), on: z.boolean() })
    .safeParse({ slug, on });
  if (!parsed.success) return { ok: false, error: "This business was not found." };
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsed.data.slug && item.status === "active",
  );
  try {
    if (!business) throw new NotFoundError();
    await setAskForPricing(business.id, user.id, parsed.data.on);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can change this." };
    }
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    logFailure("saveAskForPricingAction failed", error);
    return { ok: false, error: "This was not saved. Try again." };
  }
  revalidatePath(`/w/${business.slug}`, "layout");
  revalidatePath(`/s/${business.slug}`, "layout");
  return { ok: true };
}
