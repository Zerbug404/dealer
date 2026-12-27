"use server";

import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/auth-paths";
import { siteOrigin } from "@/lib/site-origin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Starts Google sign-in. Supabase only accepts return addresses on its allow list. */
export async function signInWithGoogle(formData: FormData) {
  await startGoogle(safeNextPath(formData.get("next")?.toString()));
}

/** Signs out and lets the person pick another Google account, then returns to the same page. */
export async function switchAccount(formData: FormData) {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  await startGoogle(safeNextPath(formData.get("next")?.toString()), { prompt: "select_account" });
}

async function startGoogle(next: string, queryParams?: Record<string, string>) {
  const callback = new URL("/auth/callback", await siteOrigin());
  callback.searchParams.set("next", next);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.toString(), queryParams },
  });
  if (error || !data.url) redirect(`/sign-in?error=unavailable&next=${encodeURIComponent(next)}`);
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/");
}
