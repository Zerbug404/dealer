"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { changeCustomerList, revokeCustomer } from "./trade-customers";
import { UnknownTradeListError } from "./trade-requests";

// Server actions for the Customers page. Owners only (docs/glossary.md).

export type CustomerChangeResult = { ok: true } | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);
const gone = {
  ok: false as const,
  error: "This customer was already revoked or changed.",
};

async function start(slug: unknown) {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/customers`);
  const parsed = slugInput.safeParse(slug);
  const business = parsed.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsed.data && item.status === "active",
      )
    : undefined;
  return { user, business: business ?? null };
}

function failed(error: unknown, where: string): CustomerChangeResult {
  if (error instanceof ForbiddenError) {
    return { ok: false, error: "Only an owner can change customers." };
  }
  if (error instanceof UnknownTradeListError) {
    return { ok: false, error: "Choose one of your price lists." };
  }
  if (error instanceof NotFoundError) return gone;
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
  return { ok: false, error: "The customer was not changed. Try again." };
}

function refresh(slug: string) {
  // Price lists show buyer counts, so refresh the whole workspace.
  revalidatePath(`/w/${slug}`, "layout");
}

/** Moves an approved buyer to another price list besides Retail. */
export async function changeCustomerListAction(
  slug: string,
  accessId: string,
  priceListId: string,
): Promise<CustomerChangeResult> {
  const { user, business } = await start(slug);
  if (!business) return { ok: false, error: "This business was not found." };
  const id = z.uuid().safeParse(accessId);
  if (!id.success) return gone;
  const list = z.uuid().safeParse(priceListId);
  if (!list.success) return failed(new UnknownTradeListError(), "changeCustomerListAction");
  try {
    await changeCustomerList(business.id, user.id, id.data, list.data);
  } catch (error) {
    return failed(error, "changeCustomerListAction failed");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Revokes an approved buyer. They see Retail on their next page view. */
export async function revokeCustomerAction(
  slug: string,
  accessId: string,
): Promise<CustomerChangeResult> {
  const { user, business } = await start(slug);
  if (!business) return { ok: false, error: "This business was not found." };
  const id = z.uuid().safeParse(accessId);
  if (!id.success) return gone;
  try {
    await revokeCustomer(business.id, user.id, id.data);
  } catch (error) {
    return failed(error, "revokeCustomerAction failed");
  }
  refresh(business.slug);
  return { ok: true };
}
