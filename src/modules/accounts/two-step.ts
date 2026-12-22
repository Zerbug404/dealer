import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Two-step sign-in with an authenticator app (Supabase MFA, TOTP). Platform admins
// need it before any admin page opens (docs/decisions/0013).

const codeInput = z
  .string()
  .max(20)
  .transform((text) => text.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^[0-9]{6}$/));

/** The 6 digits of a code, from what the person typed or pasted, or null. */
export function readCode(input: unknown): string | null {
  return codeInput.safeParse(input).data ?? null;
}

type SupabaseServer = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** The session was ended on the server, for example by finishing setup elsewhere. */
export class SessionEndedError extends Error {
  override name = "SessionEndedError";
}

/** The person's authenticator factors. Supabase checks the session with its server. */
export async function authenticatorFactors(supabase: SupabaseServer) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) {
    const ended = error.name === "AuthSessionMissingError" || error.code === "session_not_found";
    throw ended ? new SessionEndedError() : error;
  }
  const totp = data.all.filter((factor) => factor.factor_type === "totp");
  return {
    verified: totp.filter((factor) => factor.status === "verified"),
    unfinished: totp.filter((factor) => factor.status !== "verified"),
  };
}

/** Whether the signed-in person has an authenticator app, or null if their session ended. */
export async function hasAuthenticator(): Promise<boolean | null> {
  try {
    const { verified } = await authenticatorFactors(await createSupabaseServerClient());
    return verified.length > 0;
  } catch (error) {
    if (error instanceof SessionEndedError) return null;
    throw error;
  }
}
