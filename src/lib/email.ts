// Sending email through Resend's HTTP API (docs/specs/M6-launch.md, ticket 8). The key
// stays on the server: it is read from the environment and only ever sent to Resend.

const resendUrl = "https://api.resend.com/emails";

type EmailConfig = { apiKey?: string; from?: string };

function config(): EmailConfig {
  return { apiKey: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM };
}

/** Whether this deployment can send email. Without it nothing is sent or offered. */
export function emailConfigured({ apiKey, from }: EmailConfig = config()): boolean {
  return Boolean(apiKey && from);
}

export type Email = {
  to: string[];
  subject: string;
  text: string;
  /** Resend sends one email per key within a day, so a retry never sends a second. */
  idempotencyKey: string;
};

/**
 * Sends a plain-text email and says whether Resend accepted it. Tries once more after no
 * answer or a server error. Never throws, and never logs the addresses or the text.
 */
export async function sendEmail(
  email: Email,
  { apiKey, from, fetcher = fetch }: EmailConfig & { fetcher?: typeof fetch } = config(),
): Promise<boolean> {
  if (!apiKey || !from || email.to.length === 0) return false;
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
        body: JSON.stringify({ from, to: email.to, subject: email.subject, text: email.text }),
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
  console.error("sendEmail failed", { problem });
  return false;
}
