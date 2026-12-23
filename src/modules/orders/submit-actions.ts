"use server";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { siteOrigin } from "@/lib/site-origin";
import { maxTurnstileTokenLength, verifyTurnstile } from "@/lib/turnstile";
import { storeSlugPattern } from "@/lib/store-path";
import { NotFoundError, withStore } from "@/lib/tenancy";
import { buyerBusinessesFor, pickBuyer, rememberedBuyer } from "@/modules/pricing/buying-as";
import { loadStore } from "@/modules/storefront/queries";
import { readStoreSession, storeSessionCookie, whatsappChatLink } from "@/modules/storefront/rules";
import { getStoreCheckout } from "./checkout";
import { sendNewOrderEmail } from "./notifications";
import {
  checkoutMessage,
  defaultMessageTemplate,
  formatOrderNumber,
  maxLineQuantity,
  orderPhone,
} from "./rules";
import { InvalidOrderError, submitOrder, type SubmitRefusal } from "./submit";

/** As app.is_clean_text: no control characters (newlines when allowed), no direction overrides. */
function isCleanText(value: string, allowNewlines: boolean): boolean {
  const control = allowNewlines ? /[\x00-\x09\x0B-\x1F\x7F]/ : /[\x00-\x1F\x7F]/;
  return !control.test(value) && !/[\u202A-\u202E\u2066-\u2069]/.test(value);
}

const text = (max: number, what: string) =>
  z.string().trim().max(max, `${what} can be up to ${max} characters.`);

const placeOrderInput = z.object({
  slug: z.string().max(60).regex(storeSlugPattern),
  lines: z
    .array(
      z.object({ variantId: z.uuid(), quantity: z.number().int().min(1).max(maxLineQuantity) }),
    )
    .min(1)
    .max(100)
    .refine(
      (lines) => new Set(lines.map((line) => line.variantId.toLowerCase())).size === lines.length,
    ),
  details: z
    .object({
      name: text(120, "Your name").min(1, "Enter your name."),
      phone: z.string().max(30),
      shopName: text(120, "The shop name"),
      method: z.enum(["pickup", "delivery"]),
      address: text(500, "The address"),
      note: text(500, "The note"),
    })
    .superRefine((details, context) => {
      for (const field of ["name", "shopName", "address", "note"] as const) {
        // The characters app.is_clean_text refuses, checked here so the field can be named.
        if (!isCleanText(details[field], field === "address" || field === "note")) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: "Remove the special characters from this field.",
          });
        }
      }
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
  /**
   * The business checkout said this order is for, or null for the person themselves. Only
   * compared with what the server works out; it never decides who the buyer is.
   */
  buyingFor: z.uuid().nullable().optional(),
  /** The Turnstile widget's token; guests only. */
  turnstileToken: z.string().max(maxTurnstileTokenLength).optional(),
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
      reason: SubmitRefusal | "invalid" | "own-store" | "buyer" | "check" | "check-unavailable";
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
  const { slug, lines, details, expectedTotal, buyingFor, turnstileToken } = parsed.data;
  const store = await loadStore(slug);
  if (!store) return { ok: false, reason: "refused" };

  const user = await getCurrentUser();
  // Guests prove they are a person first. Signed-in buyers already did, with Google.
  if (!user) {
    const check = await verifyTurnstile(turnstileToken);
    // No token means the page had no widget (keys not set up), so guest orders are off.
    if (check !== "passed") {
      return { ok: false, reason: check === "failed" ? "check" : "check-unavailable" };
    }
  }
  let buyerBusinessId: string | null = null;
  if (user) {
    const { candidates, ownStore } = await buyerBusinessesFor(user.id, store.id);
    if (ownStore) return { ok: false, reason: "own-store" };
    buyerBusinessId = pickBuyer(candidates, await rememberedBuyer())?.id ?? null;
    // An order never moves between a person and a business, so it is not saved for a buyer
    // other than the one on the page (they joined or left a business in the meantime).
    if (buyingFor !== undefined && buyingFor !== buyerBusinessId) {
      return { ok: false, reason: "buyer" };
    }
    if (!(await hitRateLimit(rateLimitKey("order", "user", user.id), rateLimits.buyerOrders))) {
      return { ok: false, reason: "limited" };
    }
  }
  // Read before saving, so nothing after the save can fail and invite a second order.
  const [origin, template] = await Promise.all([
    siteOrigin(),
    withStore(store.slug, getStoreCheckout)
      .then((checkout) => checkout.messageTemplate)
      .catch((error) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      }),
  ]);
  // Checkout lives under /{slug}, the cookie's path, so this is this store's session.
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

  const number = formatOrderNumber(result.prefix, result.number);
  const link = `${origin}/o/${result.token}`;
  // Once the buyer has their answer, so email never delays or fails an order.
  after(() => sendNewOrderEmail(result.token, origin));
  const message = checkoutMessage(template ?? defaultMessageTemplate, {
    store: store.name,
    number,
    items: lines.length,
    total: result.total,
    link,
  });
  return { ok: true, number, link, whatsappUrl: whatsappChatLink(store.whatsapp, message) };
}
