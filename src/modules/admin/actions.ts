"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/auth";
import { closePhotosLater } from "@/lib/photo-cache";
import { siteOrigin } from "@/lib/site-origin";
import { ForbiddenError, NotFoundError, withAdmin, type AdminContext } from "@/lib/tenancy";
import { sendStoreDecisionEmail } from "@/modules/accounts/store-opening";
import {
  invitationInput,
  statusChangeInput,
  storeDecisionInput,
  type StatusChangeInput,
  type StoreDecisionInput,
} from "./rules";

export type AdminRefusal = { ok: false; error: string; needsCode?: true };
export type AdminChangeResult = { ok: true; changed: boolean } | AdminRefusal;

const problem = (error: z.ZodError): AdminRefusal => ({
  ok: false,
  error: error.issues[0]?.message ?? "Check the form.",
});

/**
 * Runs one change for a super admin; the database checks the person again. `missing` is said
 * both when the thing does not exist and when the person is not an admin.
 */
async function asSuperAdmin<T>(
  words: { missing: string; restricted: string },
  fn: (context: AdminContext) => Promise<T>,
): Promise<{ value: T } | AdminRefusal> {
  const session = await getAdminSession();
  if (!session) return { ok: false, error: "Sign in again to continue." };
  try {
    return await withAdmin(session, async (context) =>
      context.level === "super"
        ? { value: await fn(context) }
        : { ok: false as const, error: words.restricted },
    );
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return {
        ok: false,
        needsCode: true,
        error: "Enter your authenticator code again to continue.",
      };
    }
    if (error instanceof NotFoundError) return { ok: false, error: words.missing };
    throw error;
  }
}

/** Clears the resized photos of a store that buyers may no longer see (decision 0041). */
async function clearStorePhotos(tx: AdminContext["tx"], businessId: string) {
  // This version goes live before migration 0032 does. Remove the check once it has.
  const [found] = await tx.execute<{ ready: boolean }>(
    sql`select to_regprocedure('app.admin_business_photos(uuid)') is not null as ready`,
  );
  if (!found?.ready) return;
  const rows = await tx.execute<{ path: string }>(
    sql`select path from app.admin_business_photos(${businessId})`,
  );
  closePhotosLater(() => [...rows].map((row) => row.path));
}

const businessMissing = "This business was not found.";

/** Suspends or restores a business. The change and its audit entry are saved together. */
export async function setBusinessStatusAction(
  input: StatusChangeInput,
): Promise<AdminChangeResult> {
  const parsed = statusChangeInput.safeParse(input);
  if (!parsed.success) return problem(parsed.error);
  const { businessId, status, reason } = parsed.data;
  const result = await asSuperAdmin(
    {
      missing: businessMissing,
      restricted: "Only a super admin can suspend or restore a business.",
    },
    async ({ tx }) => {
      const [row] = await tx.execute<{ outcome: "changed" | "unchanged" | "missing" }>(
        sql`select app.admin_set_business_status(${businessId}, ${status}, ${reason}) as outcome`,
      );
      if (row?.outcome === "changed" && status === "suspended") {
        await clearStorePhotos(tx, businessId);
      }
      return row?.outcome;
    },
  );
  if (!("value" in result)) return result;
  if (result.value !== "changed" && result.value !== "unchanged") {
    return { ok: false, error: businessMissing };
  }
  revalidatePath("/admin", "layout");
  return { ok: true, changed: result.value === "changed" };
}

/**
 * Opens or declines a store that waits, or closes an open one. The change and its audit entry
 * are saved together; then the owners get an email. `changed` is false when the store was
 * no longer in a state this applies to.
 */
export async function decideStoreAction(input: StoreDecisionInput): Promise<AdminChangeResult> {
  const parsed = storeDecisionInput.safeParse(input);
  if (!parsed.success) return problem(parsed.error);
  const { businessId, decision } = parsed.data;
  const message = parsed.data.message || null;
  const origin = await siteOrigin();
  const result = await asSuperAdmin(
    { missing: businessMissing, restricted: "Only a super admin can open or close a store." },
    async ({ tx }) => {
      const [row] = await tx.execute<{ outcome: "changed" | "unchanged" | "missing" }>(
        sql`select app.admin_decide_store(${businessId}, ${decision}, ${message}) as outcome`,
      );
      if (row?.outcome !== "changed") return { outcome: row?.outcome, store: null };
      if (decision === "closed") await clearStorePhotos(tx, businessId);
      const [store] = await tx.execute<{ slug: string; name: string }>(
        sql`select slug, name from app.admin_business(${businessId})`,
      );
      const owners = await tx.execute<{ email: string }>(
        sql`select email from app.admin_business_members(${businessId}) where role = 'owner'`,
      );
      return {
        outcome: row.outcome,
        store: { id: businessId, ...store!, owners: owners.map(({ email }) => email) },
      };
    },
  );
  if (!("value" in result)) return result;
  const { outcome, store } = result.value;
  if (outcome !== "changed" && outcome !== "unchanged") {
    return { ok: false, error: businessMissing };
  }
  if (store) {
    after(() => sendStoreDecisionEmail(store, decision, message, origin));
  }
  revalidatePath("/admin", "layout");
  return { ok: true, changed: outcome === "changed" };
}

const invitationWords = {
  missing: "This invitation was not found.",
  restricted: "Only a super admin can invite sellers.",
};

export type InviteResult = { ok: true; email: string } | AdminRefusal;

/** Lets the Google account with this email set up one store. Sends no email. */
export async function inviteSellerAction(input: { email: string }): Promise<InviteResult> {
  const parsed = invitationInput.safeParse(input);
  if (!parsed.success) return problem(parsed.error);
  const { email } = parsed.data;
  const result = await asSuperAdmin(invitationWords, async ({ tx }) => {
    const [row] = await tx.execute<{ outcome: "invited" | "already" | "invalid" }>(
      sql`select app.admin_invite_seller(${email}) as outcome`,
    );
    return row?.outcome;
  });
  if (!("value" in result)) return result;
  if (result.value === "already") {
    return { ok: false, error: "This email already has an unused invitation." };
  }
  if (result.value !== "invited") return { ok: false, error: "Enter an email address." };
  revalidatePath("/admin/invitations");
  return { ok: true, email };
}

/** Withdraws an unused invitation. `changed` is false when it was already used or withdrawn. */
export async function withdrawInvitationAction(input: {
  invitationId: string;
}): Promise<AdminChangeResult> {
  const parsed = z.object({ invitationId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: invitationWords.missing };
  const result = await asSuperAdmin(invitationWords, async ({ tx }) => {
    const [row] = await tx.execute<{ done: boolean }>(
      sql`select app.admin_withdraw_invitation(${parsed.data.invitationId}) as done`,
    );
    return row?.done === true;
  });
  if (!("value" in result)) return result;
  revalidatePath("/admin/invitations");
  return { ok: true, changed: result.value };
}
