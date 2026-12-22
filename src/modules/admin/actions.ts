"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getAdminSession } from "@/lib/auth";
import { ForbiddenError, NotFoundError, withAdmin } from "@/lib/tenancy";
import { statusChangeInput, type StatusChangeInput } from "./rules";

export type StatusChangeResult =
  { ok: true; changed: boolean } | { ok: false; error: string; needsCode?: true };

/** Suspends or restores a business. The change and its audit entry are saved together. */
export async function setBusinessStatusAction(
  input: StatusChangeInput,
): Promise<StatusChangeResult> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "Sign in again to continue." };
  const parsed = statusChangeInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  }
  const { businessId, status, reason } = parsed.data;
  try {
    const outcome = await withAdmin(session, async ({ tx, level }) => {
      // The database refuses it too.
      if (level !== "super") return "restricted";
      const [row] = await tx.execute<{ outcome: "changed" | "unchanged" | "missing" }>(
        sql`select app.admin_set_business_status(${businessId}, ${status}, ${reason}) as outcome`,
      );
      return row?.outcome;
    });
    if (outcome === "restricted") {
      return { ok: false, error: "Only a super admin can suspend or restore a business." };
    }
    if (outcome !== "changed" && outcome !== "unchanged") {
      return { ok: false, error: "This business was not found." };
    }
    revalidatePath("/admin", "layout");
    return { ok: true, changed: outcome === "changed" };
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return {
        ok: false,
        needsCode: true,
        error: "Enter your authenticator code again to continue.",
      };
    }
    // The same words for a business that does not exist and a person who is not an admin.
    if (error instanceof NotFoundError) return { ok: false, error: "This business was not found." };
    throw error;
  }
}
