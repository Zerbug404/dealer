/**
 * Whether signing in with Google can create an account. It must match "Allow new users to
 * sign up" in Supabase, which is what really decides; this only picks the words people read.
 */
export const newAccounts = "closed" as "closed" | "open";

export const signInWords = {
  closed: {
    account: "Use the Google account you already have with DEALER. New accounts are not open yet.",
    invite: "You need a DEALER account to join. New accounts are not open yet.",
  },
  open: {
    account:
      "Use your Google account. New here? Signing in creates your free buying account. Selling is by invitation during the beta.",
    invite: "New to DEALER? Signing in creates your account.",
  },
} as const;

const errors: Record<string, string> = {
  failed: "Sign-in did not finish. Try again.",
  unavailable: "Google sign-in is not available right now. Try again in a minute.",
  closed:
    "New accounts are not open yet. Use the Google account you already have with DEALER, or get beta access.",
};

/** Why the last try did not sign the person in, by the `error` in the sign-in address. */
export function signInError(code: unknown): string | undefined {
  return typeof code === "string" && Object.hasOwn(errors, code) ? errors[code] : undefined;
}

export const connectionError = "Could not reach DEALER. Check your connection and try again.";
