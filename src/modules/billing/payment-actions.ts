"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/tenancy";
import { isoDate } from "@/lib/time";
import { getBusinessDetails, listMyBusinesses } from "@/modules/accounts/businesses";
import { paymentInput, voidInput } from "./payment-input";
import { markOrderPaid, recordPayment, voidPayment, type PaymentOutcome } from "./payments";
import { paymentMethods } from "./schema";

// Payment actions (docs/specs/M5-billing.md, ticket 5). Owners and staff both record
// and void payments; every id is looked up inside the member's active business.

export type PaymentField = "amount" | "method" | "paidOn" | "reference" | "reason";
export type PaymentResult = { ok: true } | { ok: false; error: string; field?: PaymentField };

const fields: readonly string[] = ["amount", "method", "paidOn", "reference", "reason"];
const notFound = { ok: false as const, error: "This bill was not found. Reload the page." };

const messages: Record<Exclude<PaymentOutcome, { ok: true }>["reason"], PaymentResult> = {
  "not-found": notFound,
  "void-bill": { ok: false, error: "This bill is void and takes no payments." },
  paid: { ok: false, error: "This bill is already paid." },
  amount: { ok: false, field: "amount", error: "Enter no more than the balance." },
  date: { ok: false, field: "paidOn", error: "Enter a date from 2000 up to today." },
  "already-void": { ok: false, error: "This payment is already void. Reload the page." },
  "balance-changed": {
    ok: false,
    error: "The balance changed meanwhile. It now shows the latest.",
  },
};

async function start(slug: unknown) {
  const parsed = z.string().min(1).max(60).safeParse(slug);
  const user = await requireUser(
    parsed.success ? `/w/${encodeURIComponent(parsed.data)}/bills` : "/w",
  );
  const business = parsed.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsed.data && item.status === "active",
      )
    : undefined;
  return { user, business: business ?? null };
}

function invalid(error: z.ZodError): PaymentResult {
  const issue = error.issues[0];
  const field = String(issue?.path[0] ?? "");
  return {
    ok: false,
    error: issue?.message ?? "Check the payment.",
    field: fields.includes(field) ? (field as PaymentField) : undefined,
  };
}

async function finish(
  slug: string,
  work: () => Promise<PaymentOutcome>,
  where: string,
): Promise<PaymentResult> {
  try {
    const outcome = await work();
    if (!outcome.ok) {
      const result = messages[outcome.reason];
      return outcome.message && !result.ok ? { ...result, error: outcome.message } : result;
    }
  } catch (error) {
    if (error instanceof NotFoundError) return notFound;
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    console.error(where, {
      name: error instanceof Error ? error.name : typeof error,
      code: (cause as { code?: string } | undefined)?.code,
    });
    return { ok: false, error: "The payment was not saved. Try again." };
  }
  // The bill page, the order panel and their activity show the payment.
  revalidatePath(`/w/${slug}`, "layout");
  return { ok: true };
}

/** Records a payment against a bill. */
export async function recordPaymentAction(slug: unknown, input: unknown): Promise<PaymentResult> {
  const { user, business } = await start(slug);
  if (!business) return notFound;
  const parsed = paymentInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  // No payments dated after today in the business's own time zone.
  const { timeZone } = await getBusinessDetails(business.id, user.id);
  if (parsed.data.paidOn > isoDate(new Date(), timeZone)) {
    return { ok: false, field: "paidOn", error: "Enter a date from 2000 up to today." };
  }
  return finish(
    business.slug,
    () => recordPayment(business.id, user.id, parsed.data),
    "recordPaymentAction",
  );
}

/** Voids a payment with a reason. */
export async function voidPaymentAction(slug: unknown, input: unknown): Promise<PaymentResult> {
  const { user, business } = await start(slug);
  if (!business) return notFound;
  const parsed = voidInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return finish(
    business.slug,
    () => voidPayment(business.id, user.id, parsed.data.paymentId, parsed.data.reason),
    "voidPaymentAction",
  );
}

/** Records the order's whole balance as one payment made today. */
export async function markOrderPaidAction(
  slug: unknown,
  orderId: unknown,
  method: unknown,
  expectedBalance: unknown,
): Promise<PaymentResult> {
  const { user, business } = await start(slug);
  const id = z.uuid().safeParse(orderId);
  const how = z.enum(paymentMethods).safeParse(method);
  const balance = z.number().int().min(1).safeParse(expectedBalance);
  if (!business || !id.success || !balance.success) return notFound;
  if (!how.success) return { ok: false, field: "method", error: "Choose how it was paid." };
  return finish(
    business.slug,
    async () => {
      const { timeZone } = await getBusinessDetails(business.id, user.id);
      const today = isoDate(new Date(), timeZone);
      return markOrderPaid(business.id, user.id, id.data, how.data, today, balance.data);
    },
    "markOrderPaidAction",
  );
}
