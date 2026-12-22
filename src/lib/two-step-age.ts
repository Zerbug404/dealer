import { z } from "zod";

/** How long an authenticator code opens the admin pages before it is asked for again. */
export const adminCodeHours = 12;

const methods = z.array(z.object({ method: z.string(), timestamp: z.number() }));

/**
 * Whether the person entered an authenticator code recently enough. `amr` is the claim
 * where Supabase lists how and when they signed in, in seconds; without a readable
 * entry for a code the answer is no.
 */
export function hasRecentCode(amr: unknown, now: number): boolean {
  const entries = methods.safeParse(amr).data ?? [];
  const latest = Math.max(
    ...entries.filter(({ method }) => method === "totp").map(({ timestamp }) => timestamp),
  );
  return now / 1000 - latest < adminCodeHours * 60 * 60;
}
