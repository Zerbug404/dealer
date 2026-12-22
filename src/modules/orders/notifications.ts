// The new-order email and its setting (docs/specs/M6-launch.md, ticket 8). The email
// tells the business's members an order is waiting; the Orders page stays the record.
import { sql } from "drizzle-orm";
import { emailConfigured, sendEmail, unlinked } from "@/lib/email";
import { takeEmailAllowance } from "@/lib/email-allowance";
import { formatMoney } from "@/lib/money";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { withGuest } from "@/lib/tenancy";
import { getSettingsSection, saveSettingsSection } from "@/modules/accounts/businesses";
import { writeEmail, type EmailContent } from "@/ui/email/layout";
import { formatOrderNumber } from "./rules";

/** Whether members get an email for each new order. On unless an owner turned it off. */
export async function getOrderEmailSetting(businessId: string, userId: string): Promise<boolean> {
  const { value } = await getSettingsSection(businessId, userId, "notifications");
  return (value as { orderEmail?: unknown } | null)?.orderEmail !== false;
}

/** Turns the new-order email on or off. Owners only. */
export function saveOrderEmailSetting(businessId: string, userId: string, on: boolean) {
  return saveSettingsSection(businessId, userId, "notifications", { orderEmail: on });
}

export type NewOrder = {
  number: string;
  storeName: string;
  customerName: string;
  items: number;
  total: number;
  link: string;
};

/** The email's words: the order total is the only price (M6 rules), and no notes. */
export function newOrderEmail(order: NewOrder): EmailContent {
  const total = formatMoney(order.total);
  const items = `${order.items} ${order.items === 1 ? "item" : "items"}`;
  return {
    // Not the customer's name: anyone can type anything there.
    subject: `New order ${order.number} for ${order.storeName}`,
    preview: `${items}, ${total}. Open it to confirm or decline.`,
    heading: `New order for ${order.storeName}`,
    blocks: [
      {
        type: "summary",
        rows: [
          { label: "Order", value: order.number, kind: "code" },
          { label: "Customer", detail: "As they typed it", value: unlinked(order.customerName) },
          { label: "Items", value: String(order.items) },
        ],
        total: { label: "Total", value: total },
      },
      { type: "button", label: "Open order", href: order.link },
    ],
    reason: `You got this email because you are a member of ${order.storeName} on DEALER. An owner can turn these emails off in Settings.`,
  };
}

type Row = {
  order_id: string;
  number: string | number;
  number_prefix: string;
  store_name: string;
  store_slug: string;
  customer_name: string;
  item_count: number;
  total: string | number;
  recipients: string[];
};

/**
 * Emails the business's members about an order that was just saved. Runs after the buyer
 * has their answer, and never throws: a failed email never touches the order.
 */
export async function sendNewOrderEmail(token: string, origin: string): Promise<boolean> {
  if (!emailConfigured()) return false;
  try {
    const [row] = await withGuest(({ tx }) =>
      tx.execute<Row>(sql`select * from app.new_order_email(${token})`),
    );
    if (!row) return false;
    // Past the limit only the email is skipped; the orders are all in the list.
    const key = rateLimitKey("new-order-email", row.store_slug);
    if (!(await hitRateLimit(key, rateLimits.newOrderEmail))) return false;
    if (!(await takeEmailAllowance(row.store_slug, row.recipients.length))) return false;
    return await sendEmail({
      to: row.recipients,
      sender: "orders",
      ...writeEmail(
        newOrderEmail({
          number: formatOrderNumber(row.number_prefix, Number(row.number)),
          storeName: row.store_name,
          customerName: row.customer_name,
          items: Number(row.item_count),
          total: Number(row.total),
          link: `${origin}/w/${row.store_slug}/orders?status=all&order=${row.order_id}`,
        }),
        origin,
      ),
      idempotencyKey: `new-order/${row.order_id}`,
    });
  } catch (error) {
    console.error("sendNewOrderEmail failed", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return false;
  }
}
