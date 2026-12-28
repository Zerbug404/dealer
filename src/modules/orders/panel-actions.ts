"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { logFailure } from "@/lib/log-failure";
import { siteOrigin } from "@/lib/site-origin";
import { NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { billForOrder } from "@/modules/billing/bills";
import { billLabelWords } from "@/modules/billing/rules";
import {
  addOrderNote,
  editOrder,
  moveOrder,
  OrderNotFoundError,
  OrderNotShareableError,
  recordOrderShared,
  replaceOrderLink,
} from "./order-detail";
import {
  maxLineQuantity,
  maxNoteLength,
  maxReasonLength,
  newLinkMessage,
  shareMessage,
} from "./rules";

// Server actions for the order panel. Owners and staff both work orders
// (docs/glossary.md). Every id is looked up inside the current business.

/**
 * `conflict`: the order changed meanwhile (the panel reloads it); `field`: the
 * reason or note needs fixing (shown under it); otherwise a general failure.
 */
export type PanelResult = { ok: true } | { ok: false; error: string; code?: "conflict" | "field" };
export type ShareResult =
  { ok: true; url: string } | { ok: false; error: string; code?: "conflict" | "field" };

const slugInput = z.string().min(1).max(60);
const idInput = z.uuid();
/** The order's `updatedAt` on the member's screen, as an ISO time. */
const seenInput = z.iso.datetime().transform((value) => new Date(value));
const notFound = { ok: false as const, error: "This order was not found. Reload the page." };
const conflict = {
  ok: false as const,
  code: "conflict" as const,
  error: "This order changed. It now shows the latest version.",
};

async function start(slug: unknown) {
  const parsed = slugInput.safeParse(slug);
  const user = await requireUser(
    parsed.success ? `/w/${encodeURIComponent(parsed.data)}/orders` : "/w",
  );
  const business = parsed.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsed.data && item.status === "active",
      )
    : undefined;
  return { user, business: business ?? null };
}

function refresh(slug: string) {
  // The layout shows the pending count; the list and panel show the order.
  revalidatePath(`/w/${slug}`, "layout");
}

function failed(error: unknown, where: string): PanelResult {
  if (error instanceof OrderNotFoundError || error instanceof NotFoundError) return notFound;
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const code = (cause as { code?: string } | undefined)?.code;
  logFailure(where, error);
  // A check that failed because the order moved on meanwhile (its status or lines).
  if (code === "23514") return conflict;
  return { ok: false, error: "The order could not be saved. Try again." };
}

const editInput = z
  .object({
    quantities: z.record(z.uuid(), z.number().int().min(1).max(maxLineQuantity)),
    removed: z.array(z.uuid()).max(200),
    discount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict()
  .refine((value) => Object.keys(value.quantities).length <= 200);

const editErrors: Record<string, string> = {
  "not-pending": "Only a pending order can be edited.",
  "no-lines": "An order needs at least one product. Decline it instead.",
  quantity: "A quantity is too large, below the product's minimum order, or not a whole pack.",
  discount: "The discount cannot be more than the subtotal.",
  "unknown-line": conflict.error,
};

/** Saves quantities, removed lines and the discount of a pending order, as last seen. */
export async function editOrderAction(
  slug: unknown,
  orderId: unknown,
  input: unknown,
  seen: unknown,
): Promise<PanelResult> {
  const { user, business } = await start(slug);
  const id = idInput.safeParse(orderId);
  const edit = editInput.safeParse(input);
  const version = seenInput.safeParse(seen);
  if (!business || !id.success) return notFound;
  if (!edit.success) return { ok: false, error: "Check the quantities and the discount." };
  try {
    if (!version.success) return conflict;
    const result = await editOrder(business.id, user.id, id.data, edit.data, version.data);
    if (!result.ok) {
      if (["changed", "not-pending", "unknown-line"].includes(result.reason)) return conflict;
      return { ok: false, error: editErrors[result.reason]! };
    }
  } catch (error) {
    return failed(error, "editOrderAction");
  }
  refresh(business.slug);
  return { ok: true };
}

const moveInput = z.enum(["confirmed", "declined", "completed", "cancelled"]);
const reasonInput = z.string().max(maxReasonLength * 2);

/** Confirms, declines, completes or cancels the order. */
export async function moveOrderAction(
  slug: unknown,
  orderId: unknown,
  to: unknown,
  reason: unknown,
  seen: unknown,
): Promise<PanelResult> {
  const { user, business } = await start(slug);
  const id = idInput.safeParse(orderId);
  const target = moveInput.safeParse(to);
  const text = reasonInput.safeParse(reason);
  const version = seenInput.safeParse(seen);
  if (!business || !id.success || !target.success) return notFound;
  if (!text.success) {
    return {
      ok: false,
      code: "field",
      error: `Keep the reason to ${maxReasonLength} characters.`,
    };
  }
  try {
    if (!version.success) return conflict;
    const result = await moveOrder(
      business.id,
      user.id,
      id.data,
      target.data,
      text.data,
      version.data,
    );
    if (!result.ok) {
      if (result.reason !== "reason") return conflict;
      return {
        ok: false,
        code: "field",
        error: `Enter a reason the buyer will see, up to ${maxReasonLength} characters.`,
      };
    }
  } catch (error) {
    return failed(error, "moveOrderAction");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Adds an internal note to the order's activity. */
export async function addOrderNoteAction(
  slug: unknown,
  orderId: unknown,
  text: unknown,
): Promise<PanelResult> {
  const { user, business } = await start(slug);
  const id = idInput.safeParse(orderId);
  const note = z
    .string()
    .max(maxNoteLength * 2)
    .safeParse(text);
  if (!business || !id.success) return notFound;
  if (!note.success) {
    return { ok: false, code: "field", error: `Keep the note to ${maxNoteLength} characters.` };
  }
  try {
    const saved = await addOrderNote(business.id, user.id, id.data, note.data);
    if (!saved) {
      return {
        ok: false,
        code: "field",
        error: `Write a note of up to ${maxNoteLength} characters.`,
      };
    }
  } catch (error) {
    return failed(error, "addOrderNoteAction");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Records the share and returns the WhatsApp address with the message to the buyer. */
export async function shareOrderAction(slug: unknown, orderId: unknown): Promise<ShareResult> {
  const { user, business } = await start(slug);
  const id = idInput.safeParse(orderId);
  if (!business || !id.success) return notFound;
  try {
    const origin = await siteOrigin();
    // The bill first, so a failure here records no share that was never sent.
    const bill = await billForOrder(business.id, user.id, id.data);
    const order = await recordOrderShared(business.id, user.id, id.data);
    const text = shareMessage({
      store: order.storeName,
      number: order.number,
      status: order.status,
      total: order.total,
      link: `${origin}/o/${order.token}`,
      bill:
        bill && !bill.voided
          ? { name: billLabelWords[bill.label].title, number: bill.number, total: bill.total }
          : null,
    });
    refresh(business.slug);
    return { ok: true, url: `https://wa.me/${order.phone}?text=${encodeURIComponent(text)}` };
  } catch (error) {
    if (error instanceof OrderNotShareableError) return conflict;
    const result = failed(error, "shareOrderAction");
    return result.ok ? notFound : result;
  }
}

/** Replaces the order's link; the old one stops working at once. */
export async function replaceOrderLinkAction(
  slug: unknown,
  orderId: unknown,
  seen: unknown,
): Promise<PanelResult> {
  const { user, business } = await start(slug);
  const id = idInput.safeParse(orderId);
  const version = seenInput.safeParse(seen);
  if (!business || !id.success) return notFound;
  try {
    if (!version.success) return conflict;
    const result = await replaceOrderLink(business.id, user.id, id.data, version.data);
    if (!result.ok) return conflict;
  } catch (error) {
    return failed(error, "replaceOrderLinkAction");
  }
  refresh(business.slug);
  return { ok: true };
}

/** Records the share and returns the WhatsApp address with the order's new link. */
export async function shareNewLinkAction(slug: unknown, orderId: unknown): Promise<ShareResult> {
  const { user, business } = await start(slug);
  const id = idInput.safeParse(orderId);
  if (!business || !id.success) return notFound;
  try {
    const origin = await siteOrigin();
    const order = await recordOrderShared(business.id, user.id, id.data, { linkOnly: true });
    const text = newLinkMessage({
      store: order.storeName,
      number: order.number,
      link: `${origin}/o/${order.token}`,
    });
    refresh(business.slug);
    return { ok: true, url: `https://wa.me/${order.phone}?text=${encodeURIComponent(text)}` };
  } catch (error) {
    if (error instanceof OrderNotShareableError) return conflict;
    const result = failed(error, "shareNewLinkAction");
    return result.ok ? notFound : result;
  }
}
