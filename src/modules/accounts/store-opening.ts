// Opening a store (decision 0032): its owner asks, DEALER decides. The emails here only tell
// people to look; the workspace and the admin pages stay the record.
import { eq, sql } from "drizzle-orm";
import { demoKind } from "@/lib/demo";
import { emailConfigured, sendEmail, unlinked } from "@/lib/email";
import { takeEmailAllowance } from "@/lib/email-allowance";
import { logFailure } from "@/lib/log-failure";
import { contactEmail } from "@/lib/site";
import { withBusiness } from "@/lib/tenancy";
import { writeEmail, type EmailContent } from "@/ui/email/layout";
import { businesses } from "./schema";

/** The store's state, when its owner last asked, and DEALER's message. Members. */
export function getStoreOpening(businessId: string, userId: string) {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        state: businesses.storeState,
        requestedAt: businesses.storeRequestedAt,
        message: businesses.storeMessage,
      })
      .from(businesses)
      .where(eq(businesses.id, businessId));
    return row!;
  });
}

export type StoreOpening = Awaited<ReturnType<typeof getStoreOpening>>;

export type OpeningOutcome = "requested" | "unchanged" | "whatsapp" | "products" | "limited";

/** Asks DEALER to open the store. Owners only; null when the business has no store. */
export function requestStoreOpening(businessId: string, userId: string) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const [row] = await tx.execute<{ outcome: OpeningOutcome | null }>(
        sql`select app.request_store_opening() as outcome`,
      );
      return row?.outcome ?? null;
    },
    { requireRole: "owner" },
  );
}

type Store = { id: string; slug: string; name: string };

/** To DEALER: a store is waiting for an answer. */
export function storeWaitingEmail(store: Store, origin: string): EmailContent {
  return {
    // Not the store's name: its owner can call it anything.
    subject: "A store asks to open",
    preview: "Look at it, then open or decline it.",
    heading: "A store asks to open",
    blocks: [
      {
        type: "summary",
        rows: [
          { label: "Business", detail: "As they named it", value: unlinked(store.name) },
          { label: "Store address", value: store.slug },
        ],
      },
      { type: "button", label: "Review store", href: `${origin}/admin/businesses/${store.id}` },
    ],
    reason: "You got this email because DEALER opens every new store by hand.",
  };
}

/** To DEALER: a store it approved, or is checking, has another name now. */
export function storeRenamedEmail(store: Store, before: string, origin: string): EmailContent {
  return {
    subject: "A store changed its name",
    preview: "Check that the new name is fine.",
    heading: "A store changed its name",
    blocks: [
      {
        type: "summary",
        rows: [
          { label: "Before", value: unlinked(before) },
          { label: "Now", value: unlinked(store.name) },
          { label: "Store address", value: store.slug },
        ],
      },
      { type: "button", label: "Review store", href: `${origin}/admin/businesses/${store.id}` },
    ],
    reason:
      "You got this email because DEALER approved this store, or is checking it, under its old name.",
  };
}

export type StoreDecision = "open" | "declined" | "closed";

/** To the owners: what DEALER decided. The note is DEALER's own words. */
export function storeDecisionEmail(
  store: Store,
  decision: StoreDecision,
  note: string | null,
  origin: string,
): EmailContent {
  const words = {
    open: {
      subject: `${store.name} is open`,
      preview: "Buyers can now see your store and order.",
      button: { label: "View store", href: `${origin}/${store.slug}` },
    },
    declined: {
      subject: `${store.name} was not opened yet`,
      preview: "Read what to change, then ask again.",
      button: { label: "Open workspace", href: `${origin}/w/${store.slug}` },
    },
    closed: {
      subject: `${store.name} was closed`,
      preview: "Buyers cannot see your store for now.",
      button: { label: "Open workspace", href: `${origin}/w/${store.slug}` },
    },
  }[decision];
  return {
    subject: words.subject,
    preview: words.preview,
    heading: words.subject,
    blocks: [
      { type: "text", text: words.preview },
      ...(note ? [{ type: "section" as const, title: "Message from DEALER", text: note }] : []),
      { type: "button", ...words.button },
    ],
    reason: `You got this email because you are an owner of ${store.name} on DEALER.`,
  };
}

/**
 * Sends one of the emails above after its work is saved. Never throws. An email to DEALER
 * counts apart from the store's own, so a store cannot use up its day to stop one.
 */
async function send(
  store: Store,
  to: string[] | "dealer",
  content: EmailContent,
  key: string,
  origin: string,
) {
  const inbox = contactEmail();
  const addresses = to === "dealer" ? (inbox ? [inbox] : []) : to;
  if (!emailConfigured() || addresses.length === 0 || demoKind(store.slug)) return false;
  try {
    const counter = to === "dealer" ? "dealer-inbox" : store.slug;
    if (!(await takeEmailAllowance(counter, addresses.length))) return false;
    return await sendEmail({
      to: addresses,
      sender: "stores",
      ...writeEmail(content, origin),
      idempotencyKey: key,
    });
  } catch (error) {
    logFailure("store email failed", error);
    return false;
  }
}

export function sendStoreWaitingEmail(store: Store, requestedAt: Date, origin: string) {
  const key = `store-waiting/${store.id}-${requestedAt.getTime()}`;
  return send(store, "dealer", storeWaitingEmail(store, origin), key, origin);
}

export function sendStoreRenamedEmail(store: Store, before: string, origin: string) {
  const key = `store-renamed/${store.id}-${Date.now()}`;
  return send(store, "dealer", storeRenamedEmail(store, before, origin), key, origin);
}

export function sendStoreDecisionEmail(
  store: Store & { owners: string[] },
  decision: StoreDecision,
  note: string | null,
  origin: string,
) {
  const key = `store-${decision}/${store.id}-${Date.now()}`;
  return send(store, store.owners, storeDecisionEmail(store, decision, note, origin), key, origin);
}
