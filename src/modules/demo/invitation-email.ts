import { emailConfigured, sendEmail } from "@/lib/email";
import { takeEmailAllowance } from "@/lib/email-allowance";
import { logFailure } from "@/lib/log-failure";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { formatDate } from "@/lib/time";
import { writeEmail, type EmailContent } from "@/ui/email/layout";

// The email a super admin sends to someone who may use the demos (decision 0045). It gives no
// access itself: its link is the same for everyone, and the database checks who signs in.

export type InvitationOutcome = "sent" | "recent" | "limit" | "failed";
type Person = { id: string; email: string; until: Date };

const dayLength = 86_400_000;

export function demoInvitationEmail(
  { email, until }: Pick<Person, "email" | "until">,
  origin: string,
  now = new Date(),
): EmailContent {
  const days = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / dayLength));
  const lastDay = formatDate(until, "Asia/Colombo");
  return {
    subject: "Your private DEALER demo is ready",
    preview: `Try made-up stores as a seller and as a buyer, until ${lastDay}.`,
    heading: "Your private demo is ready",
    blocks: [
      {
        type: "text",
        text: "DEALER invited you to try its demo businesses. Run a store as the seller, then order from it as a retail or trade buyer. You work in your own copy, and nothing you do there reaches a real business.",
      },
      {
        type: "summary",
        rows: [
          { label: "Google account", value: email },
          { label: "Time left", value: days === 1 ? "1 day" : `${days} days` },
          { label: "Access ends", value: lastDay },
        ],
      },
      { type: "button", label: "Explore your private demo", href: `${origin}/demo` },
      {
        type: "section",
        title: "How to sign in",
        text: `Open the link and choose Sign in with Google. Use ${email}: the demos open only for this account. Then pick a business and open its dashboard or its storefront.`,
      },
    ],
    reason: "You got this email because DEALER gave this address access to its demo.",
    security: "If you did not expect this, ignore this email. Nothing happens unless you sign in.",
  };
}

/** Emails the invitation, once in ten minutes for the same end date. Never throws. */
export async function sendDemoInvitation(
  person: Person,
  origin: string,
): Promise<InvitationOutcome> {
  if (!emailConfigured()) return "failed";
  try {
    const key = rateLimitKey("demo-invitation", person.id, String(person.until.getTime()));
    if (!(await hitRateLimit(key, rateLimits.demoInvitation))) return "recent";
    if (!(await takeEmailAllowance("invitations", 1))) return "limit";
    const accepted = await sendEmail({
      to: [person.email],
      sender: "demos",
      ...writeEmail(demoInvitationEmail(person, origin), origin),
      idempotencyKey: `demo-invitation/${person.id}-${Date.now()}`,
    });
    return accepted ? "sent" : "failed";
  } catch (error) {
    logFailure("demo invitation failed", error);
    return "failed";
  }
}
