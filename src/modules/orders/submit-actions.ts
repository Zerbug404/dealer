"use server";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { siteOrigin } from "@/lib/site-origin";
import { NotFoundError, storeSlugPattern, withStore } from "@/lib/tenancy";
import { buyerBusinessesFor, pickBuyer, rememberedBuyer } from "@/modules/pricing/buying-as";
import { loadStore } from "@/modules/storefront/queries";
import { readStoreSession, storeSessionCookie, whatsappChatLink } from "@/modules/storefront/rules";
import { getStoreCheckout } from "./checkout";
import {
  checkoutMessage,
  defaultMessageTemplate,
  formatOrderNumber,
  maxLineQuantity,
  orderPhone,
} from "./rules";
import { InvalidOrderError, submitOrder, type SubmitRefusal } from "./submit";

const text = (max: number) => z.string().trim().max(max);

const placeOrderInput = z.object({
  slug: z.string().max(60).regex(storeSlugPattern),
  lines: z
    .array(
      z.object({ variantId: z.uuid(), quantity: z.number().int().min(1).max(maxLineQuantity) }),
    )
    .min(1)
    .max(100),
  details: z
    .object({
      name: text(120).min(1, "Enter your name."),
      phone: z.string().max(30),
      shopName: text(120),
      method: z.enum(["pickup", "delivery"]),
      address: text(500),
      note: text(500),
    })
    .superRefine((details, context) => {
      if (!orderPhone(details.phone)) {
        context.addIssue({
          code: "custom",
          path: ["phone"],
          message: "Enter a WhatsApp number, for example 077 123 4567.",
        });
      }
      if (details.method === "delivery" && !details.address) {
        context.addIssue({
          code: "custom",
          path: ["address"],
          message: "Enter the delivery address.",
        });
      }
    }),
  expectedTotal: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export type PlaceOrderInput = z.input<typeof placeOrderInput>;

export type PlaceOrderResult =
  | {
      ok: true;
      number: string;
      link: string;
      /** Opens the store's WhatsApp chat with the order message; null without a number. */
      whatsappUrl: string | null;
    }
  | {
      ok: false;
      reason: SubmitRefusal | "invalid" | "own-store";
      field?: string;
      message?: string;
    };

/**
 * Saves the buyer's order and returns the WhatsApp link to send it. The order exists
 * before WhatsApp opens. A signed-in person orders for the business they buy as.
 */
export async function placeOrderAction(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const parsed = placeOrderInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues.find((item) => item.path[0] === "details");
    return {
      ok: false,
      reason: "invalid",
      field: issue ? String(issue.path[1]) : undefined,
      message: issue?.message,
    };
  }
  const { slug, lines, details, expectedTotal } = parsed.data;
  const store = await loadStore(slug);
  if (!store) return { ok: false, reason: "refused" };

  const user = await getCurrentUser();
  let buyerBusinessId: string | null = null;
  if (user) {
    const { candidates, ownStore } = await buyerBusinessesFor(user.id, store.id);
    if (ownStore) return { ok: false, reason: "own-store" };
    buyerBusinessId = pickBuyer(candidates, await rememberedBuyer())?.id ?? null;
  }
  // The store's visit session groups the order with the visit for analytics and limits
  // repeated submits. It never identifies the buyer.
  const sessionId =
    readStoreSession((await cookies()).get(storeSessionCookie)?.value) ?? randomUUID();

  let result;
  try {
    result = await submitOrder({
      userId: user?.id ?? null,
      buyerBusinessId,
      storeSlug: store.slug,
      sessionId,
      lines,
      details: { ...details, phone: orderPhone(details.phone)! },
      expectedTotal,
    });
  } catch (error) {
    if (error instanceof InvalidOrderError) return { ok: false, reason: "invalid" };
    throw error;
  }
  if (result.outcome !== "created") return { ok: false, reason: result.outcome };

  const template = await withStore(store.slug, getStoreCheckout)
    .then((checkout) => checkout.messageTemplate)
    .catch((error) => {
      if (error instanceof NotFoundError) return null;
      throw error;
    });
  const number = formatOrderNumber(result.prefix, result.number);
  const link = `${await siteOrigin()}/o/${result.token}`;
  const message = checkoutMessage(template ?? defaultMessageTemplate, {
    store: store.name,
    number,
    items: lines.length,
    total: result.total,
    link,
  });
  return { ok: true, number, link, whatsappUrl: whatsappChatLink(store.whatsapp, message) };
}
