"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { CustomerOrdersChangedError, deleteGuestDetails } from "./customer-details";

// Deleting a guest customer's details. Owners only (docs/specs/M6-launch.md).

export type DeleteDetailsResult = { ok: true } | { ok: false; error: string };

const input = z.object({
  slug: z.string().min(1).max(60),
  phone: z.string().regex(/^[0-9]{9,15}$/),
  shownOrders: z.number().int().min(1),
});
const changed = {
  ok: false as const,
  error: "This customer's orders have changed. Close this, check them, and try again.",
};

/**
 * Deletes the name, phone, shop, address and note of one guest. Cannot be undone, so it
 * stops when the guest no longer has the number of orders the owner was shown.
 */
export async function deleteCustomerDetailsAction(
  slug: unknown,
  phone: unknown,
  shownOrders: unknown,
): Promise<DeleteDetailsResult> {
  const parsed = input.safeParse({ slug, phone, shownOrders });
  const user = await requireUser(
    parsed.success ? `/w/${encodeURIComponent(parsed.data.slug)}/customers` : "/w",
  );
  if (!parsed.success) return changed;
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsed.data.slug && item.status === "active",
  );
  if (!business) return { ok: false, error: "This business was not found. Reload the page." };
  try {
    await deleteGuestDetails(business.id, user.id, parsed.data.phone, parsed.data.shownOrders);
  } catch (error) {
    if (error instanceof CustomerOrdersChangedError) {
      revalidatePath(`/w/${business.slug}`, "layout");
      return changed;
    }
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can delete customer details." };
    }
    if (error instanceof NotFoundError) {
      return { ok: false, error: "This business was not found. Reload the page." };
    }
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    // Never the message: it can hold the phone number.
    console.error("deleteCustomerDetailsAction", {
      name: error instanceof Error ? error.name : typeof error,
      code: (cause as { code?: string } | undefined)?.code,
    });
    return { ok: false, error: "The details were not deleted. Try again." };
  }
  revalidatePath(`/w/${business.slug}`, "layout");
  return { ok: true };
}
