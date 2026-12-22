"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { billingSettingsInput } from "./billing-settings";
import { saveBillingSettings } from "./settings";

// Billing settings (M5 ticket 3). Owners only: settings are owner work (glossary).

export type BillingSettingsField = "vatRate" | "vatNumber" | "footer";

export type BillingSettingsResult =
  { ok: true } | { ok: false; error: string; field?: BillingSettingsField };

const fields: readonly string[] = ["vatRate", "vatNumber", "footer"];

/** Saves the billing settings for the business at `slug`. */
export async function saveBillingSettingsAction(
  slug: string,
  input: unknown,
): Promise<BillingSettingsResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/settings`);
  const parsedSlug = z.string().min(1).max(60).safeParse(slug);
  if (!parsedSlug.success) return { ok: false, error: "This business was not found." };
  const parsed = billingSettingsInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path[0] ?? "");
    return {
      ok: false,
      error: issue?.message ?? "Check the billing settings.",
      field: fields.includes(field) ? (field as BillingSettingsField) : undefined,
    };
  }
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsedSlug.data && item.status === "active",
  );
  try {
    if (!business) throw new NotFoundError();
    await saveBillingSettings(business.id, user.id, parsed.data);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can change billing settings." };
    }
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    console.error("saveBillingSettingsAction failed", {
      name: error instanceof Error ? error.name : typeof error,
      code: (cause as { code?: string } | undefined)?.code,
    });
    return { ok: false, error: "The billing settings were not saved. Try again." };
  }
  revalidatePath(`/w/${business.slug}/settings`);
  return { ok: true };
}
