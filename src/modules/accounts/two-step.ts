import { createSupabaseServerClient } from "@/lib/supabase/server";

// Two-step sign-in with an authenticator app (Supabase MFA, TOTP). Platform admins
// need it before any admin page opens (docs/decisions/0013).

/** The 6 digits of a code, from what the person typed or pasted, or null. */
export function readCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 20) return null;
  const digits = input.replace(/[\s-]/g, "");
  return /^[0-9]{6}$/.test(digits) ? digits : null;
}

type SupabaseServer = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** The person's authenticator factors. Supabase checks the session with its server. */
export async function authenticatorFactors(supabase: SupabaseServer) {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  const totp = data.all.filter((factor) => factor.factor_type === "totp");
  return {
    verified: totp.filter((factor) => factor.status === "verified"),
    unfinished: totp.filter((factor) => factor.status !== "verified"),
  };
}

/** Whether the signed-in person has finished setting up an authenticator app. */
export async function hasAuthenticator(): Promise<boolean> {
  const { verified } = await authenticatorFactors(await createSupabaseServerClient());
  return verified.length > 0;
}
