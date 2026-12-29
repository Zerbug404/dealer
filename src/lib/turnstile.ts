// Cloudflare Turnstile on guest checkout (docs/specs/M4-orders.md, ticket 9) and on the beta
// registration (decision 0044). The secret
// stays on the server: it is read from the environment and only ever sent to Cloudflare.

const siteverifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare's tokens are at most 2,048 characters. */
export const maxTurnstileTokenLength = 2048;

export type TurnstileOutcome = "passed" | "failed" | "missing" | "unavailable";

/** Which form the widget is on; a token minted for another form fails. */
export type TurnstileAction = "checkout" | "beta";

type VerifyOptions = {
  action?: TurnstileAction;
  secret?: string;
  production?: boolean;
  /** Where a production token must have been solved. */
  hostnames?: string[];
  fetcher?: typeof fetch;
};

/**
 * The site's own host and its bare or www twin, from NEXT_PUBLIC_SITE_URL; or the list in
 * TURNSTILE_HOSTNAMES (CI sets Cloudflare's test host, example.com).
 */
export function turnstileHostnames(env: Record<string, string | undefined> = process.env) {
  const listed = env.TURNSTILE_HOSTNAMES?.split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  if (listed?.length) return listed;
  if (!env.NEXT_PUBLIC_SITE_URL) return [];
  const host = new URL(env.NEXT_PUBLIC_SITE_URL).hostname.toLowerCase();
  return [host, host.startsWith("www.") ? host.slice(4) : `www.${host}`];
}

/**
 * Asks Cloudflare whether a widget token is genuine. Anything other than a clear yes
 * fails: a malformed token, an error from Cloudflare, no answer in time, another action,
 * or (in production) another host. No token at all is "missing": the page had no widget.
 * Without a secret, production refuses ("unavailable") and local development passes,
 * since the widget only renders when its site key is set.
 */
export async function verifyTurnstile(
  token: string | undefined,
  {
    action = "checkout",
    secret = process.env.TURNSTILE_SECRET_KEY,
    production = process.env.NODE_ENV === "production",
    hostnames = turnstileHostnames(),
    fetcher = fetch,
  }: VerifyOptions = {},
): Promise<TurnstileOutcome> {
  if (!secret) return production ? "unavailable" : "passed";
  if (!token) return "missing";
  if (token.length > maxTurnstileTokenLength) return "failed";
  try {
    const response = await fetcher(siteverifyUrl, {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return "failed";
    const body = (await response.json()) as {
      success?: unknown;
      action?: unknown;
      hostname?: unknown;
    };
    if (body.success !== true) return "failed";
    // Cloudflare's test keys report no action; a real token carries the widget's.
    if (body.action && body.action !== action) return "failed";
    if (production) {
      const host = typeof body.hostname === "string" ? body.hostname.toLowerCase() : "";
      if (!hostnames.includes(host)) return "failed";
    }
    return "passed";
  } catch {
    // Never log the request: it carries the secret.
    return "failed";
  }
}
