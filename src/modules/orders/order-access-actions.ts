"use server";

import { sql } from "drizzle-orm";
import { withGuest } from "@/lib/tenancy";
import { orderTokenPattern } from "./order-link";
import { newBrowserSecret, orderBrowserDays, rememberOrderBrowser } from "./order-visitor";
import { orderPhone } from "./rules";

export type NumberCheckState = {
  error: string | null;
  /** What was typed, so a refused number can be corrected. */
  typed: string;
};

const errors: Record<string, string> = {
  wrong: "That number doesn’t match this order. Check it and try again.",
  limited: "Too many tries. Try again later, or message the store.",
};
const invalidLink = "This order link is not valid. Ask the store for a new one.";

/**
 * Opens the order in this browser for 7 days when the typed number is the order's WhatsApp
 * number. The database counts the tries and compares (app.check_order_number). Setting the
 * cookie makes Next.js render the page again, now with the full order.
 */
export async function checkOrderNumberAction(
  token: unknown,
  _previous: NumberCheckState,
  form: FormData,
): Promise<NumberCheckState> {
  const typed = String(form.get("phone") ?? "").slice(0, 30);
  if (typeof token !== "string" || !orderTokenPattern.test(token)) {
    return { error: invalidLink, typed };
  }
  const phone = orderPhone(typed);
  if (!phone) {
    return { error: "Enter a WhatsApp number, for example 077 123 4567.", typed };
  }
  const browser = newBrowserSecret();
  const rows = await withGuest(({ tx }) =>
    tx.execute<{ answer: string }>(
      sql`select app.check_order_number(${token}, ${phone}, ${browser.hash}) as answer`,
    ),
  );
  const answer = rows[0]?.answer ?? "unknown";
  if (answer !== "opened") return { error: errors[answer] ?? invalidLink, typed };
  await rememberOrderBrowser(token, browser.secret, orderBrowserDays.numberChecked);
  return { error: null, typed: "" };
}
