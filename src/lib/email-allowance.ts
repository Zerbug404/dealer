import { hitRateLimit, rateLimitKey, rateLimits } from "./rate-limit";

/** One counter for every email the platform sends in a day. */
export const allEmailsKey = rateLimitKey("all-emails-day");

/**
 * Counts an email's recipients towards the store's and the platform's day, and says whether
 * it may be sent. Past a limit only the email is skipped: what it reports is in the workspace.
 */
export async function takeEmailAllowance(storeSlug: string, recipients: number): Promise<boolean> {
  // The store's own share first, so a store past it stops using up everyone's.
  const storeDay = rateLimitKey("store-emails-day", storeSlug);
  if (!(await hitRateLimit(storeDay, rateLimits.storeEmailsPerDay, recipients))) return false;
  if (await hitRateLimit(allEmailsKey, rateLimits.allEmailsPerDay, recipients)) return true;
  // In the logs, because this is the sign that a bigger email plan is needed.
  console.warn("Email skipped: today's email limit is used up");
  return false;
}
