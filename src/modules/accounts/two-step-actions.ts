"use server";

import { getAdminSession } from "@/lib/auth";
import { hitRateLimit, rateLimitKey, rateLimits } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { authenticatorFactors, readCode, SessionEndedError } from "./two-step";

// Setting up and using an authenticator app. Every action works only on the
// signed-in person's own factors, which Supabase checks from their session. The
// setup key is returned once to that person and is never logged or stored by us.

const signedOut = "Sign in again to continue.";
const wrongFormat = "Enter the 6 digits from your authenticator app.";
const tooMany = "Too many tries. Wait a few minutes and try again.";
const alreadySetUp = "Two-step sign-in is already set up. Reload the page.";
const tryLater = "This is not working right now. Try again in a minute.";

export type TwoStepResult = { ok: true } | { ok: false; error: string };
export type TwoStepSetup =
  { ok: true; factorId: string; qrCode: string; key: string } | { ok: false; error: string };

/** Turns a Supabase refusal into words. Codes: https://supabase.com/docs/guides/auth/debugging/error-codes */
function refusal(error: { code?: string; status?: number }): TwoStepResult {
  if (error.code === "mfa_verification_failed") {
    return { ok: false, error: "That code did not match. Wait for the next one and try again." };
  }
  if (error.status === 429) return { ok: false, error: tooMany };
  return { ok: false, error: tryLater };
}

type Factors = Awaited<ReturnType<typeof authenticatorFactors>>;
type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** Runs `fn` with the signed-in person's factors, within their limit for `kind`. */
async function withFactors<T>(
  kind: "code" | "setup",
  fn: (supabase: Supabase, factors: Factors) => Promise<T>,
): Promise<T | { ok: false; error: string }> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: signedOut };
  const limit = kind === "code" ? rateLimits.twoStepCode : rateLimits.twoStepSetup;
  if (!(await hitRateLimit(rateLimitKey(`two-step-${kind}`, session.id), limit))) {
    return { ok: false, error: tooMany };
  }
  const supabase = await createSupabaseServerClient();
  let factors: Factors;
  try {
    factors = await authenticatorFactors(supabase);
  } catch (error) {
    return { ok: false, error: error instanceof SessionEndedError ? signedOut : tryLater };
  }
  return fn(supabase, factors);
}

/** Starts setup: a new key to scan. Replaces any setup that was never finished. */
export async function startTwoStepAction(): Promise<TwoStepSetup> {
  return withFactors<TwoStepSetup>("setup", async (supabase, { verified, unfinished }) => {
    if (verified.length > 0) return { ok: false, error: alreadySetUp };
    for (const factor of unfinished) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
      // Never leave an older key working beside the new one.
      if (error) return { ok: false, error: tryLater };
    }
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      issuer: "DEALER",
    });
    if (error || !data) return { ok: false, error: tryLater };
    return { ok: true, factorId: data.id, qrCode: data.totp.qr_code, key: data.totp.secret };
  });
}

/** Finishes setup with the first code. The session then counts as two-step. */
export async function finishTwoStepAction(
  factorId: unknown,
  input: unknown,
): Promise<TwoStepResult> {
  const code = readCode(input);
  if (!code) return { ok: false, error: wrongFormat };
  return withFactors<TwoStepResult>("code", async (supabase, { verified, unfinished }) => {
    // A leftover setup must never become a second way in.
    if (verified.length > 0) return { ok: false, error: alreadySetUp };
    const factor = unfinished.find((item) => item.id === factorId);
    if (!factor) {
      return { ok: false, error: "This setup has expired. Reload the page and start again." };
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    return error ? refusal(error) : { ok: true };
  });
}

/** Checks a code for this session. */
export async function enterCodeAction(input: unknown): Promise<TwoStepResult> {
  const code = readCode(input);
  if (!code) return { ok: false, error: wrongFormat };
  return withFactors<TwoStepResult>("code", async (supabase, { verified }) => {
    const factor = verified[0];
    if (!factor) {
      return { ok: false, error: "Two-step sign-in is not set up yet. Reload the page." };
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    return error ? refusal(error) : { ok: true };
  });
}
