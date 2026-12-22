import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getAdminSession } from "@/lib/auth";
import { signInPath } from "@/lib/auth-paths";
import { NotFoundError } from "@/lib/tenancy";
import { getAdminLevel, isPlatformAdmin } from "@/modules/admin/queries";

/** Admin dates. DEALER's staff work in Sri Lanka. */
export const adminTimeZone = "Asia/Colombo";

/**
 * The signed-in platform admin, with two-step sign-in done. The layout and every
 * admin page call it. People who are not admins get the 404 page before anything
 * mentions a code, and the database functions check all of it again.
 */
export const loadAdmin = cache(async () => {
  const session = await getAdminSession();
  if (!session) redirect(signInPath("/admin"));
  if (!(await isPlatformAdmin(session.id))) notFound();
  if (!session.twoStep) redirect("/account/two-step?next=/admin");
  return session;
});

/** The admin's level, or the 404 page when the database refuses their authenticator. */
export const loadAdminLevel = cache(async () => orNotFound(getAdminLevel(await loadAdmin())));

/** The page's title, only for admins: anyone else learns nothing from the response. */
export async function adminTitle(title: string): Promise<Metadata> {
  await loadAdmin();
  return { title: `${title} · DEALER admin` };
}

/** Shows the 404 page when a read finds nothing, or the person stopped being an admin. */
export async function orNotFound<T>(read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}
