// Cloudflare Turnstile on guest checkout (docs/specs/M4-orders.md, ticket 9). The secret
// stays on the server: it is read from the environment and only ever sent to Cloudflare.

const siteverifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare's tokens are at most 2,048 characters. */
export const maxTurnstileTokenLength = 2048;

export type TurnstileOutcome = "passed" | "failed" | "unavailable";

type VerifyOptions = {
  secret?: string;
  production?: boolean;
  fetcher?: typeof fetch;
};

/**
 * Asks Cloudflare whether a widget token is genuine. Anything other than a clear yes
 * fails: a missing or malformed token, an error from Cloudflare, or no answer in time.
 * Without a secret, production refuses ("unavailable") and local development passes,
 * since the widget only renders when its site key is set.
 */
export async function verifyTurnstile(
  token: string | undefined,
  {
    secret = process.env.TURNSTILE_SECRET_KEY,
    production = process.env.NODE_ENV === "production",
    fetcher = fetch,
  }: VerifyOptions = {},
): Promise<TurnstileOutcome> {
  if (!secret) return production ? "unavailable" : "passed";
  if (!token || token.length > maxTurnstileTokenLength) return "failed";
  try {
    const response = await fetcher(siteverifyUrl, {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return "failed";
    const body = (await response.json()) as { success?: unknown };
    return body.success === true ? "passed" : "failed";
  } catch {
    // Never log the request: it carries the secret.
    return "failed";
  }
}
