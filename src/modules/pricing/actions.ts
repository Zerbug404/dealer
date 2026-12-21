"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { maxPriceLists, priceListInput } from "./input";
import {
  createPriceList,
  deletePriceList,
  PriceListInUseError,
  PriceListLimitError,
  PriceListNameTakenError,
  updatePriceList,
} from "./price-lists";

// Server actions for price lists. Owners only (docs/glossary.md).

export type PriceListField = "name" | "label" | "percentOff";
export type PriceListResult = { ok: true } | { ok: false; error: string; field?: PriceListField };

const slugInput = z.string().min(1).max(60);
const businessNotFound = { ok: false as const, error: "This business was not found." };
const listNotFound = {
  ok: false as const,
  error: "This price list was not found. Reload the page.",
};

async function start(slug: unknown) {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/price-lists`);
  const parsed = slugInput.safeParse(slug);
  const business = parsed.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsed.data && item.status === "active",
      )
    : undefined;
  return { user, business: business ?? null };
}

function invalid(input: unknown): PriceListResult | null {
  const parsed = priceListInput.safeParse(input);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  const field = issue?.path[0];
  return {
    ok: false,
    error: issue?.message ?? "Check the price list.",
    ...(field === "name" || field === "label" || field === "percentOff" ? { field } : {}),
  };
}

function failed(error: unknown, where: string, message: string): PriceListResult {
  if (error instanceof PriceListNameTakenError) {
    return { ok: false, error: "A price list with this name already exists.", field: "name" };
  }
  if (error instanceof PriceListInUseError) {
    const buyers = error.buyers === 1 ? "1 buyer uses" : `${error.buyers} buyers use`;
    return {
      ok: false,
      error: `${buyers} this list. Move them to another list before deleting it.`,
    };
  }
  if (error instanceof PriceListLimitError) {
    return { ok: false, error: `You can have up to ${maxPriceLists} price lists besides Retail.` };
  }
  if (error instanceof ForbiddenError) {
    return { ok: false, error: "Only an owner can change price lists." };
  }
  if (error instanceof NotFoundError) return listNotFound;
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
  return { ok: false, error: message };
}

function refresh(slug: string) {
  revalidatePath(`/w/${slug}`, "layout");
}

/** Creates a price list for the business at `slug`. */
export async function createPriceListAction(
  slug: string,
  input: unknown,
): Promise<PriceListResult> {
  const { user, business } = await start(slug);
  if (!business) return businessNotFound;
  const bad = invalid(input);
  if (bad) return bad;
  try {
    await createPriceList(business.id, user.id, priceListInput.parse(input));
  } catch (error) {
    return failed(
      error,
      "createPriceListAction failed",
      "The price list was not added. Try again.",
    );
  }
  refresh(business.slug);
  return { ok: true };
}

/** Saves a price list's name, label and rule. */
export async function updatePriceListAction(
  slug: string,
  priceListId: string,
  input: unknown,
): Promise<PriceListResult> {
  const { user, business } = await start(slug);
  if (!business) return businessNotFound;
  const id = z.uuid().safeParse(priceListId);
  if (!id.success) return listNotFound;
  const bad = invalid(input);
  if (bad) return bad;
  try {
    await updatePriceList(business.id, user.id, id.data, priceListInput.parse(input));
  } catch (error) {
    return failed(
      error,
      "updatePriceListAction failed",
      "The price list was not saved. Try again.",
    );
  }
  refresh(business.slug);
  return { ok: true };
}

/** Deletes a price list and its entered prices. */
export async function deletePriceListAction(
  slug: string,
  priceListId: string,
): Promise<PriceListResult> {
  const { user, business } = await start(slug);
  if (!business) return businessNotFound;
  const id = z.uuid().safeParse(priceListId);
  if (!id.success) return listNotFound;
  try {
    await deletePriceList(business.id, user.id, id.data);
  } catch (error) {
    return failed(
      error,
      "deletePriceListAction failed",
      "The price list was not deleted. Try again.",
    );
  }
  refresh(business.slug);
  return { ok: true };
}
