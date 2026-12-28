import { demoKind } from "./demo";
import { logFailure } from "./log-failure";
import { hitRateLimit, rateLimitKey, rateLimits } from "./rate-limit";

/** One counter for every email the platform sends in a day. */
export const allEmailsKey = rateLimitKey("all-emails-day");
/** Counts the alerts about that counter being full. */
export const limitAlertKey = rateLimitKey("all-emails-alert-day");

/**
 * Counts an email's recipients towards the store's and the platform's day, and says whether
 * it may be sent. Past a limit only the email is skipped: what it reports is in the workspace.
 * `share` is a smaller part of the platform's day, for a kind of email that must leave room.
 */
export async function takeEmailAllowance(
  storeSlug: string,
  recipients: number,
  share?: { key: string; limit: { max: number; seconds: number } },
): Promise<boolean> {
  // Nothing about a demo is emailed. The database gives no addresses for one either.
  if (demoKind(storeSlug)) return false;
  // The store's own share first, so a store past it stops using up everyone's.
  const storeDay = rateLimitKey("store-emails-day", storeSlug);
  if (!(await hitRateLimit(storeDay, rateLimits.storeEmailsPerDay, recipients))) return false;
  if (share && !(await hitRateLimit(share.key, share.limit, recipients))) return false;
  if (await hitRateLimit(allEmailsKey, rateLimits.allEmailsPerDay, recipients)) return true;
  // In the logs, because this is the sign that a bigger email plan is needed.
  console.warn("Email skipped: today's email limit is used up");
  // One alert a day: a flood of orders must not become a flood of alerts.
  if (await hitRateLimit(limitAlertKey, rateLimits.emailLimitAlert)) {
    logFailure("Email skipped", new Error("Today's email limit is used up"));
  }
  return false;
}
