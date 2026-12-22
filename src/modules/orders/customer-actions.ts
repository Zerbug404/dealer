"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { deleteGuestDetails } from "./customer-details";

// Deleting a guest customer's details. Owners only (docs/specs/M6-launch.md).

export type DeleteDetailsResult = { ok: true; orders: number } | { ok: false; error: string };

const input = z.object({
  slug: z.string().min(1).max(60),
  phone: z.string().regex(/^[0-9]{9,15}$/),
});
const gone = {
  ok: false as const,
  error: "No guest orders have this number. The details may already be deleted.",
};

/** Deletes the name, phone, shop, address and note of one guest. Cannot be undone. */
export async function deleteCustomerDetailsAction(
  slug: unknown,
  phone: unknown,
): Promise<DeleteDetailsResult> {
  const parsed = input.safeParse({ slug, phone });
  const user = await requireUser(
    parsed.success ? `/w/${encodeURIComponent(parsed.data.slug)}/customers` : "/w",
  );
  if (!parsed.success) return gone;
  const business = (await listMyBusinesses(user.id)).find(
    (item) => item.slug === parsed.data.slug && item.status === "active",
  );
  if (!business) return { ok: false, error: "This business was not found. Reload the page." };
  let orders: number;
  try {
    orders = await deleteGuestDetails(business.id, user.id, parsed.data.phone);
  } catch (error) {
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
  if (orders === 0) return gone;
  revalidatePath(`/w/${business.slug}`, "layout");
  return { ok: true, orders };
}
