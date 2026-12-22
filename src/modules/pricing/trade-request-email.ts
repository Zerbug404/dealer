// The trade request email and its setting (docs/specs/M6-launch.md, ticket 12). The email
// tells the seller's owners a request is waiting; the Trade requests page stays the record.
import { sql } from "drizzle-orm";
import { emailConfigured, sendEmail, unlinked } from "@/lib/email";
import { takeEmailAllowance } from "@/lib/email-allowance";
import { logFailure } from "@/lib/log-failure";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { withUser } from "@/lib/tenancy";
import { getSettingsSection, saveSettingsSection } from "@/modules/accounts/businesses";
import { writeEmail, type EmailContent } from "@/ui/email/layout";

/** Whether owners get an email for each trade request. On unless an owner turned it off. */
export async function getTradeEmailSetting(businessId: string, userId: string): Promise<boolean> {
  const { value } = await getSettingsSection(businessId, userId, "tradeNotifications");
  return (value as { requestEmail?: unknown } | null)?.requestEmail !== false;
}

/** Turns the trade request email on or off. Owners only. */
export function saveTradeEmailSetting(businessId: string, userId: string, on: boolean) {
  return saveSettingsSection(businessId, userId, "tradeNotifications", { requestEmail: on });
}

/** The email's words. The buyer's message stays in the workspace: a stranger wrote it. */
export function tradeRequestEmail(request: {
  storeName: string;
  buyerName: string;
  link: string;
}): EmailContent {
  return {
    // Not the buyer's name: anyone can call a business anything.
    subject: `New trade price request for ${request.storeName}`,
    preview: "Open it to approve or decline.",
    heading: `New trade request for ${request.storeName}`,
    blocks: [
      {
        type: "summary",
        rows: [
          {
            label: "Business",
            detail: "As they named it",
            value: unlinked(request.buyerName),
          },
        ],
      },
      { type: "text", text: "They see your retail prices until you approve them." },
      { type: "button", label: "Open request", href: request.link },
    ],
    reason: `You got this email because you are an owner of ${request.storeName} on DEALER. You can turn these emails off in Settings.`,
  };
}

type Row = {
  request_id: string;
  requested_at: string | Date;
  store_name: string;
  buyer_name: string;
  recipients: string[];
};

/**
 * Emails the seller's owners about a request that was just sent. Runs after the buyer has
 * their answer, and never throws: a failed email never touches the request.
 */
export async function sendTradeRequestEmail(
  userId: string,
  storeSlug: string,
  buyerId: string,
  origin: string,
): Promise<boolean> {
  if (!emailConfigured()) return false;
  try {
    const [row] = await withUser(userId, ({ tx }) =>
      tx.execute<Row>(sql`select * from app.trade_request_email(${storeSlug}, ${buyerId}::uuid)`),
    );
    if (!row) return false;
    // Sending the form again answers "requested" again: one email per request, and the
    // repeats never use up anyone's daily emails.
    const request = `${row.request_id}-${new Date(row.requested_at).getTime()}`;
    const once = rateLimitKey("trade-request-email", request);
    if (!(await hitRateLimit(once, rateLimits.tradeRequestEmail))) return false;
    const count = row.recipients.length;
    // A flood of requests, from one person or many, cannot hold back the order emails.
    const sender = rateLimitKey("trade-emails-sender", userId);
    if (!(await hitRateLimit(sender, rateLimits.tradeEmailsPerSender))) return false;
    const store = rateLimitKey("trade-emails-store", storeSlug);
    if (!(await hitRateLimit(store, rateLimits.tradeEmailsPerStore, count))) return false;
    const share = { key: rateLimitKey("trade-emails-day"), limit: rateLimits.tradeEmailsPerDay };
    if (!(await takeEmailAllowance(storeSlug, count, share))) return false;
    return await sendEmail({
      to: row.recipients,
      sender: "trade",
      ...writeEmail(
        tradeRequestEmail({
          storeName: row.store_name,
          buyerName: row.buyer_name,
          link: `${origin}/w/${storeSlug}/trade-requests`,
        }),
        origin,
      ),
      idempotencyKey: `trade-request/${request}`,
    });
  } catch (error) {
    logFailure("sendTradeRequestEmail failed", error);
    return false;
  }
}
