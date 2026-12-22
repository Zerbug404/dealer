"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { issueBill } from "./bills";

// Bill actions (docs/specs/M5-billing.md, ticket 4). Owners and staff both issue
// bills; the order id is looked up inside the signed-in member's active business.

export type IssueBillResult = { ok: true; billId: string } | { ok: false; error: string };

const notFound = { ok: false as const, error: "This order was not found. Reload the page." };
const reasons = {
  "not-found": notFound.error,
  "not-billable": "Only a confirmed or completed order can be billed. Reload the page.",
  exists: "This order already has a bill. Reload the page.",
} as const;

/** Issues the bill for a confirmed or completed order and returns its id. */
export async function issueBillAction(slug: unknown, orderId: unknown): Promise<IssueBillResult> {
  const parsedSlug = z.string().min(1).max(60).safeParse(slug);
  const user = await requireUser(
    parsedSlug.success ? `/w/${encodeURIComponent(parsedSlug.data)}/orders` : "/w",
  );
  const id = z.uuid().safeParse(orderId);
  const business = parsedSlug.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsedSlug.data && item.status === "active",
      )
    : undefined;
  if (!business || !id.success) return notFound;
  try {
    const outcome = await issueBill(business.id, user.id, id.data);
    if (!outcome.ok) return { ok: false, error: reasons[outcome.reason] };
    revalidatePath(`/w/${business.slug}`, "layout");
    return { ok: true, billId: outcome.id };
  } catch (error) {
    // The member left the business meanwhile.
    if (error instanceof NotFoundError) return notFound;
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    console.error("issueBillAction failed", {
      name: error instanceof Error ? error.name : typeof error,
      code: (cause as { code?: string } | undefined)?.code,
    });
    return { ok: false, error: "The bill could not be issued. Try again." };
  }
}
