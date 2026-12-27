import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/auth-paths";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Google sends the person back here with a one-time code, which becomes a session cookie. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, request.nextUrl.origin));
  }

  const failed = new URL("/sign-in", request.nextUrl.origin);
  // Supabase's code for a Google account it has no user for, while sign-ups are closed.
  const closed = request.nextUrl.searchParams.get("error_code") === "signup_disabled";
  failed.searchParams.set("error", closed ? "closed" : "failed");
  failed.searchParams.set("next", next);
  return NextResponse.redirect(failed);
}
