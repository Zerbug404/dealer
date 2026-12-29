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
import { demoKind, demoPhone } from "@/lib/demo";
import { NotFoundError } from "@/lib/tenancy";
import { buyingAt } from "@/modules/pricing/buying-as";
import { loadStore } from "@/modules/storefront/queries";
import { readStoreSession, storeSessionCookie, whatsappChatLink } from "@/modules/storefront/rules";
import { viewStore } from "@/modules/storefront/viewing";
import { getStoreCheckout } from "./checkout";
import { sendNewOrderEmail } from "./notifications";
import { newBrowserSecret, orderBrowserDays, rememberOrderBrowser } from "./order-visitor";
import {
  checkoutMessage,
  defaultMessageTemplate,
  formatOrderNumber,
  maxLineQuantity,
  orderContents,
  orderPhone,
} from "./rules";
import {
  findSubmission,
  InvalidOrderError,
  submitOrder,
  type OrderDetails,
  type OrderLine,
  type SubmitRefusal,
  type SubmitResult,
} from "./submit";

/** As app.is_clean_text: no control characters (newlines when allowed), no direction overrides. */
function isCleanText(value: string, allowNewlines: boolean): boolean {
  const control = allowNewlines ? /[\x00-\x09\x0B-\x1F\x7F]/ : /[\x00-\x1F\x7F]/;
  return !control.test(value) && !/[\u202A-\u202E\u2066-\u2069]/.test(value);
}

const text = (max: number, what: string) =>
  z.string().trim().max(max, `${what} can be up to ${max} characters.`);

const placeOrderInput = z.object({
  slug: z.string().max(60).regex(storeSlugPattern),
  /**
   * Made by the browser for each checkout, so sending it again never saves a second order
   * (decision 0028). Missing only from a page opened before this existed.
   */
  submissionId: z.uuid().optional(),
  lines: z
    .array(
      z.object({
        variantId: z.uuid(),
        quantity: z.number().int().min(1).max(maxLineQuantity),
        /** Missing only from a page opened before units were kept. */
        unit: z.string().min(1).max(20).optional(),
      }),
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

export type OrderAnswer = {
  number: string;
  /** Null once the seller replaced the order's link: only they give out the new one. */
  link: string | null;
  /** Opens the store's WhatsApp chat with the order message; null without a number or link. */
  whatsappUrl: string | null;
  /**
   * Set when this checkout had already saved the order: "same" when it holds what the page
   * sent, "changed" when the buyer changed something after it was saved.
   */
  earlier: "same" | "changed" | null;
};

export type PlaceOrderResult =
  | ({ ok: true } & OrderAnswer)
  | {
      ok: false;
      reason:
        | SubmitRefusal
        | "used"
        | "invalid"
        | "own-store"
        | "choose"
        | "buyer"
        | "check"
        | "check-unavailable";
      field?: string;
      message?: string;
    };

const checkOrderInput = placeOrderInput.pick({ slug: true, lines: true }).extend({
  submissionId: z.uuid(),
  buyingFor: z.uuid().nullable(),
  /** Null when the page was reopened and no longer has them. */
  details: placeOrderInput.shape.details.nullable(),
});

export type CheckOrderInput = z.input<typeof checkOrderInput>;

export type CheckOrderResult =
  | { status: "saved"; order: OrderAnswer }
  /** Nothing was saved, an order this person may not see has the id, or no answer. */
  | { status: "none" | "used" | "unknown" };

/**
 * Tells a checkout whose answer was lost whether its order was saved. Only the browser that
 * made the submission id has it, and a signed-in person's order is shown only to them.
 */
export async function checkOrderAction(input: CheckOrderInput): Promise<CheckOrderResult> {
  const parsed = checkOrderInput.safeParse(input);
  if (!parsed.success) return { status: "unknown" };
  const { slug, submissionId, buyingFor, lines, details } = parsed.data;
  const store = await loadStore(slug);
  if (!store) return { status: "unknown" };
  const browser = newBrowserSecret();
  const found = await findSubmission({
    userId: (await getCurrentUser())?.id ?? null,
    storeSlug: store.slug,
    submissionId,
    buyerBusinessId: buyingFor,
    lines,
    details: details && storedDetails(details, slug),
    browserHash: browser.hash,
  });
  if (found.outcome === "refused") return { status: "unknown" };
  if (found.outcome !== "saved") return { status: found.outcome };
  await rememberBrowser(found, browser.secret);
  return {
    status: "saved",
    order: orderAnswer(store, found, lines, await answerParts(store.slug)),
  };
}

/**
 * Saves the buyer's order and returns the WhatsApp link to send it. The order exists
 * before WhatsApp opens. A signed-in person orders for the business they buy as. Sending the
 * same checkout again gives back the order it already saved.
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
  const { slug, submissionId, lines, details, expectedTotal, buyingFor, turnstileToken } =
    parsed.data;
  const store = await loadStore(slug);
  // A preview and a public example take no orders. The database refuses them too.
  if (!store || store.preview || store.demo === "master") return { ok: false, reason: "refused" };

  const user = await getCurrentUser();
  // A guest's order opens in full in the browser that placed it (decision 0030).
  const browser = newBrowserSecret();
  // An order this checkout already saved comes first: its security check is used up, and the
  // store's prices, stock or limits may have changed since.
  if (submissionId) {
    const found = await findSubmission({
      userId: user?.id ?? null,
      storeSlug: store.slug,
      submissionId,
      buyerBusinessId: buyingFor ?? null,
      lines,
      details: storedDetails(details, slug),
      browserHash: browser.hash,
    });
    if (found.outcome === "saved") {
      await rememberBrowser(found, browser.secret);
      return { ok: true, ...orderAnswer(store, found, lines, await answerParts(store.slug)) };
    }
    if (found.outcome !== "none") return { ok: false, reason: found.outcome };
  }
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
    const { ownStore, buyer, mustChoose } = await buyingAt(user.id, store.id);
    if (ownStore) return { ok: false, reason: "own-store" };
    // Never guessed: someone with several businesses says which one first (decision 0033).
    if (mustChoose) return { ok: false, reason: "choose" };
    buyerBusinessId = buyer?.id ?? null;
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
  const parts = await answerParts(store.slug);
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
      details: storedDetails(details, slug),
      expectedTotal,
      submissionId: submissionId ?? null,
      browserHash: browser.hash,
    });
  } catch (error) {
    if (error instanceof InvalidOrderError) return { ok: false, reason: "invalid" };
    throw error;
  }
  if (result.outcome !== "created" && result.outcome !== "saved") {
    return { ok: false, reason: result.outcome };
  }
  await rememberBrowser(result, browser.secret);
  // Once the buyer has their answer, so email never delays or fails an order. An order saved
  // by an earlier send had its email then.
  const { outcome, token } = result;
  if (outcome === "created" && token) after(() => sendNewOrderEmail(token, parts.origin));
  return { ok: true, ...orderAnswer(store, result, lines, parts) };
}

/** Keeps the secret in this browser when the database recognised it for the order. */
async function rememberBrowser(
  order: { token: string | null; recognised: boolean },
  secret: string,
) {
  if (order.token && order.recognised) {
    await rememberOrderBrowser(order.token, secret, orderBrowserDays.ordered);
  }
}

/** The details as the database takes them. */
function storedDetails(
  details: z.output<typeof placeOrderInput>["details"],
  slug: string,
): OrderDetails {
  const phone = orderPhone(details.phone)!;
  // A demo never keeps a number that could be someone's. The database refuses one too.
  return { ...details, phone: demoKind(slug) ? demoPhone(phone) : phone };
}

/** The site's address and the store's own message, for the answer about an order. */
async function answerParts(slug: string) {
  const [origin, template] = await Promise.all([
    siteOrigin(),
    viewStore(slug, getStoreCheckout)
      .then((checkout) => checkout.messageTemplate)
      .catch((error) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      }),
  ]);
  return { origin, template: template ?? defaultMessageTemplate };
}

function orderAnswer(
  store: { name: string; whatsapp: string },
  order: Extract<SubmitResult, { outcome: "created" | "saved" }>,
  sentLines: readonly OrderLine[],
  { origin, template }: { origin: string; template: string },
): OrderAnswer {
  const number = formatOrderNumber(order.prefix, order.number);
  const earlier = order.outcome === "created" ? null : order.same ? "same" : "changed";
  // The seller has the order and changed its link, so there is nothing left to send them.
  if (!order.token) return { number, link: null, whatsappUrl: null, earlier };
  const link = `${origin}/o/${order.token}`;
  const message = checkoutMessage(template, {
    store: store.name,
    number,
    // An order saved before the buyer changed something holds other quantities than these.
    items: orderContents(order.lines, order.outcome === "created" || order.same ? sentLines : []),
    total: order.total,
    link,
  });
  return {
    number,
    link,
    whatsappUrl: whatsappChatLink(store.whatsapp, message),
    earlier,
  };
}
