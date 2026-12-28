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
import { demoAccessInput } from "@/modules/demo/rules";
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

/**
 * Clears the resized photos of a store that buyers may no longer see (decision 0041). Runs on
 * its own after the change is saved, so it can never undo a suspension.
 */
async function clearStorePhotos(businessId: string) {
  const session = await getAdminSession();
  if (!session) return;
  closePhotosLater(() =>
    withAdmin(session, async ({ tx }) => {
      const rows = await tx.execute<{ path: string }>(
        sql`select path from app.admin_business_photos(${businessId})`,
      );
      return rows.map((row) => row.path);
    }),
  );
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
      return row?.outcome;
    },
  );
  if (!("value" in result)) return result;
  if (result.value !== "changed" && result.value !== "unchanged") {
    return { ok: false, error: businessMissing };
  }
  if (result.value === "changed" && status === "suspended") await clearStorePhotos(businessId);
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
    if (decision === "closed") await clearStorePhotos(businessId);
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

const demoWords = {
  missing: "This was not found. Reload the page.",
  restricted: "Only a super admin can manage demos.",
};

/**
 * Lets a Google email use the demo businesses for some days, or moves the end date of access
 * they already have. It gives nothing else: no store, no admin rights (decision 0045).
 */
export async function giveDemoAccessAction(input: {
  email: string;
  days: string;
}): Promise<{ ok: true; email: string; changed: boolean } | AdminRefusal> {
  const parsed = demoAccessInput.safeParse(input);
  if (!parsed.success) return problem(parsed.error);
  const { email, days } = parsed.data;
  const result = await asSuperAdmin(demoWords, async ({ tx }) => {
    const [row] = await tx.execute<{ outcome: "given" | "changed" | "invalid" }>(
      sql`select app.admin_give_demo_access(${email}, ${days}) as outcome`,
    );
    return row?.outcome;
  });
  if (!("value" in result)) return result;
  if (result.value !== "given" && result.value !== "changed") {
    return { ok: false, error: "This email cannot be used." };
  }
  revalidatePath("/admin/demos");
  return { ok: true, email, changed: result.value === "changed" };
}

/** Deletes a person's demo copies. `end` also takes their access away, at once. */
export async function clearDemosAction(input: {
  accessId: string;
  end: boolean;
}): Promise<AdminChangeResult> {
  const parsed = z.object({ accessId: z.uuid(), end: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: demoWords.missing };
  const result = await asSuperAdmin(demoWords, async ({ tx }) => {
    const [row] = await tx.execute<{ done: boolean }>(
      sql`select app.admin_clear_demos(${parsed.data.accessId}, ${parsed.data.end}) as done`,
    );
    return row?.done === true;
  });
  if (!("value" in result)) return result;
  revalidatePath("/admin/demos");
  return { ok: true, changed: result.value };
}

/** Whether people can open new copies of a demo, and whether everyone may look at its store. */
export async function setDemoAction(input: {
  demoId: string;
  available: boolean;
  isPublic: boolean;
}): Promise<AdminChangeResult> {
  const parsed = z
    .object({ demoId: z.uuid(), available: z.boolean(), isPublic: z.boolean() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: demoWords.missing };
  const { demoId, available, isPublic } = parsed.data;
  const result = await asSuperAdmin(demoWords, async ({ tx }) => {
    const [row] = await tx.execute<{ done: boolean }>(
      sql`select app.admin_set_demo(${demoId}, ${available}, ${isPublic}) as done`,
    );
    return row?.done === true;
  });
  if (!("value" in result)) return result;
  if (!result.value) return { ok: false, error: demoWords.missing };
  revalidatePath("/admin/demos");
  return { ok: true, changed: true };
}
