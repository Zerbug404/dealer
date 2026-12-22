import { io } from "next/cache";
import { redirect } from "next/navigation";
import { signInPath } from "./auth-paths";
import { createSupabaseServerClient } from "./supabase/server";
import type { AdminSession } from "./tenancy";
import { hasRecentCode } from "./two-step-age";

export type CurrentUser = { id: string; email: string };

/** The signed-in user, from a verified Supabase token, or null. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  // Reading the session checks its expiry against the clock, so it must run per request.
  await io();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
}

/** The signed-in user; sends anyone else to sign in. Use in every workspace page and action. */
export async function requireUser(next?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(signInPath(next));
  return user;
}

/**
 * The signed-in user and whether this session passed two-step sign-in (Supabase
 * assurance level aal2, from the verified token) in the last 12 hours. For platform
 * admin pages and actions, with `withAdmin`.
 */
export async function getAdminSession(): Promise<(CurrentUser & AdminSession) | null> {
  await io();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  const sessionId = typeof claims.session_id === "string" ? claims.session_id : "";
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : "",
    sessionId,
    twoStep: sessionId !== "" && claims.aal === "aal2" && hasRecentCode(claims.amr, Date.now()),
  };
}
