"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { logFailure } from "@/lib/log-failure";
import { storePath } from "@/lib/store-path";
import { withUser } from "@/lib/tenancy";
import { demoBuyerCookie } from "@/modules/pricing/buying-as";
import { demoBuyers, demoSlugInput, openDemoInput } from "./rules";

export type DemoResult = { ok: false; error: string };

const notAvailable = "This demo is not available to you. Reload the page.";

/** The Postgres error code, also when Drizzle wrapped the error. */
function errorCode(error: unknown): string | undefined {
  const { code, cause } = error as { code?: string; cause?: unknown };
  return code ?? (cause ? errorCode(cause) : undefined);
}

/** Runs one of the database's demo functions as the person; it checks their access. */
async function demoSlug(userId: string, call: SQL): Promise<{ slug: string } | DemoResult> {
  try {
    const slug = await withUser(userId, async ({ tx }) => {
      const [row] = await tx.execute<{ slug: string | null }>(sql`select ${call} as slug`);
      return row?.slug;
    });
    return slug ? { slug } : { ok: false, error: notAvailable };
  } catch (error) {
    const code = errorCode(error);
    if (code === "42501") return { ok: false, error: notAvailable };
    if (code === "DL006") {
      return { ok: false, error: "Too many demos are open right now. Try again in an hour." };
    }
    logFailure("opening a demo failed", error);
    return { ok: false, error: "The demo was not opened. Try again." };
  }
}

/** Opens the person's own copy of a demo, making it the first time. Answers only a problem. */
export async function openDemoAction(input: {
  master: string;
  view: "seller" | "store";
}): Promise<DemoResult> {
  const user = await requireUser("/demo");
  const parsed = openDemoInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: notAvailable };
  const opened = await demoSlug(user.id, sql`app.open_demo(${parsed.data.master})`);
  if (!("slug" in opened)) return opened;
  redirect(parsed.data.view === "seller" ? `/w/${opened.slug}` : storePath(opened.slug));
}

/** Throws the person's copy away and makes a fresh one. */
export async function restartDemoAction(slug: string): Promise<{ ok: true } | DemoResult> {
  const user = await requireUser("/demo");
  const parsed = demoSlugInput.safeParse(slug);
  if (!parsed.success) return { ok: false, error: notAvailable };
  const opened = await demoSlug(user.id, sql`app.restart_demo(${parsed.data})`);
  if (!("slug" in opened)) return opened;
  revalidatePath("/demo");
  return { ok: true };
}

/**
 * Chooses which customer the person plays in their demo stores. Only a preference: what it
 * can show is checked against their own demos on every page.
 */
export async function playDemoBuyerAction(form: FormData): Promise<void> {
  await requireUser("/demo");
  const parsed = z.enum(demoBuyers).safeParse(form.get("as"));
  if (!parsed.success) return;
  (await cookies()).set(demoBuyerCookie, parsed.data, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  const store = demoSlugInput.safeParse(form.get("store"));
  if (store.success) revalidatePath(`/s/${store.data}`, "layout");
}
