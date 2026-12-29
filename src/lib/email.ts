// Sending email through Resend's HTTP API (docs/email.md). The key stays on the server: it
// is read from the environment and only ever sent to Resend.
import type { WrittenEmail } from "@/ui/email/layout";
import { logFailure } from "./log-failure";
import { contactEmail } from "./site";

const resendUrl = "https://api.resend.com/emails";

/** Who an email comes from. Add one here when a new kind of email is built. */
const senders = {
  orders: { name: "DEALER Orders", mailbox: "orders" },
  trade: { name: "DEALER Trade", mailbox: "trade" },
  stores: { name: "DEALER Stores", mailbox: "stores" },
  demos: { name: "DEALER", mailbox: "demos" },
} as const;

type EmailConfig = { apiKey?: string; domain?: string; replyTo?: string | null };

function config(): EmailConfig {
  return {
    apiKey: process.env.RESEND_API_KEY,
    domain: process.env.EMAIL_DOMAIN,
    replyTo: contactEmail(),
  };
}

/** Whether this deployment can send email. Without it nothing is sent or offered. */
export function emailConfigured({ apiKey, domain }: EmailConfig = config()): boolean {
  return Boolean(apiKey && domain);
}

/**
 * A space after dots and before "//", so mail apps never turn a typed name such as
 * `evil.example/login` into a link inside a DEALER email. `S.Perera` reads `S. Perera`.
 */
export function unlinked(name: string): string {
  return name.replace(/([.\u3002\uff0e\uff61])(?=[^\s.])/g, "$1 ").replaceAll("//", "/ /");
}

export type Email = WrittenEmail & {
  to: string[];
  sender: keyof typeof senders;
  /** Resend sends one email per key within a day, so a retry never sends a second. */
  idempotencyKey: string;
};

/**
 * Sends an email and says whether Resend accepted it. Replies go to DEALER's contact
 * address, where people answer. Tries once more after no answer or a server error.
 * Never throws, and never logs the addresses or the text.
 */
export async function sendEmail(
  email: Email,
  { apiKey, domain, replyTo, fetcher = fetch }: EmailConfig & { fetcher?: typeof fetch } = config(),
): Promise<boolean> {
  if (!apiKey || !domain || email.to.length === 0) return false;
  const { name, mailbox } = senders[email.sender];
  const body = JSON.stringify({
    from: `${name} <${mailbox}@${domain}>`,
    to: email.to,
    ...(replyTo ? { reply_to: replyTo } : {}),
    subject: email.subject,
    html: email.html,
    text: email.text,
    // Asks out-of-office replies not to answer.
    headers: { "Auto-Submitted": "auto-generated" },
  });
  let problem = "no answer";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetcher(resendUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": email.idempotencyKey,
        },
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) return true;
      problem = `status ${response.status}`;
      // A refusal (a wrong key, an unverified domain) will not change on a second try.
      if (response.status < 500 && response.status !== 429) break;
    } catch {
      problem = "no answer";
    }
  }
  // Nobody sees a missing email, so it raises an alert: a wrong key would stop them all.
  logFailure(
    "sendEmail failed",
    Object.assign(new Error(`Email not sent: ${problem}`), { code: problem }),
  );
  return false;
}
