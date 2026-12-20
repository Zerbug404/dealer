"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { siteOrigin } from "@/lib/site-origin";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { listMyBusinesses } from "./businesses";
import { roles } from "./schema";
import {
  acceptInvitation,
  createInvitation,
  InvitationLimitError,
  maxLiveInvitations,
  removeStaff,
  revokeInvitation,
} from "./team";

export type TeamResult = { ok: true } | { ok: false; error: string };
export type InviteResult =
  | { ok: true; link: string; role: (typeof roles)[number]; expiresAt: string }
  | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);
const idInput = z.uuid();
const tokenInput = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

function logFailure(where: string, error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
}

/** The active business behind a store address, among the signed-in person's own. */
async function myBusiness(userId: string, slug: string) {
  return (await listMyBusinesses(userId)).find(
    (item) => item.slug === slug && item.status === "active",
  );
}

function refused(error: unknown, action: string): { ok: false; error: string } {
  if (error instanceof ForbiddenError) return { ok: false, error: `Only an owner can ${action}.` };
  if (error instanceof NotFoundError)
    return { ok: false, error: "This was not found. Reload the page." };
  logFailure(`team action failed: ${action}`, error);
  return { ok: false, error: "That did not work. Try again." };
}

/** Creates an invite link for a role and returns it, once. Owners only. */
export async function createInviteAction(slug: string, role: string): Promise<InviteResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/team`);
  const input = z.object({ slug: slugInput, role: z.enum(roles) }).safeParse({ slug, role });
  if (!input.success) return { ok: false, error: "Choose a role for the link." };
  const business = await myBusiness(user.id, input.data.slug);
  if (!business) return { ok: false, error: "This was not found. Reload the page." };
  try {
    const invite = await createInvitation(business.id, user.id, input.data.role);
    revalidatePath(`/w/${input.data.slug}/team`);
    return {
      ok: true,
      link: `${await siteOrigin()}/invite/${invite.token}`,
      role: invite.role,
      expiresAt: invite.expiresAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof InvitationLimitError) {
      return {
        ok: false,
        error: `You have ${maxLiveInvitations} unused links. Revoke some before creating more.`,
      };
    }
    return refused(error, "create invite links");
  }
}

/** Stops an unused link from working. Owners only. */
export async function revokeInviteAction(slug: string, invitationId: string): Promise<TeamResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/team`);
  const input = z.object({ slug: slugInput, id: idInput }).safeParse({ slug, id: invitationId });
  if (!input.success) return { ok: false, error: "This was not found. Reload the page." };
  const business = await myBusiness(user.id, input.data.slug);
  if (!business) return { ok: false, error: "This was not found. Reload the page." };
  try {
    await revokeInvitation(business.id, user.id, input.data.id);
  } catch (error) {
    return refused(error, "revoke invite links");
  }
  revalidatePath(`/w/${input.data.slug}/team`);
  return { ok: true };
}

/** Removes a staff member from the business. Owners only. */
export async function removeStaffAction(slug: string, memberUserId: string): Promise<TeamResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/team`);
  const input = z.object({ slug: slugInput, id: idInput }).safeParse({ slug, id: memberUserId });
  if (!input.success) return { ok: false, error: "This was not found. Reload the page." };
  const business = await myBusiness(user.id, input.data.slug);
  if (!business) return { ok: false, error: "This was not found. Reload the page." };
  try {
    await removeStaff(business.id, user.id, input.data.id);
  } catch (error) {
    return refused(error, "remove staff");
  }
  revalidatePath(`/w/${input.data.slug}`, "layout");
  return { ok: true };
}

export type AcceptState = { error?: string };

const acceptErrors: Record<string, string> = {
  used: "This invite link has already been used. Ask the owner for a new one.",
  expired: "This invite link has expired. Ask the owner for a new one.",
  revoked: "This invite link was cancelled. Ask the owner for a new one.",
  unavailable: "This business is not available right now.",
  invalid: "This invite link is not valid. Check that you copied all of it.",
};

/** Joins the business behind an invite link and opens its workspace. */
export async function acceptInviteAction(token: string): Promise<AcceptState> {
  const parsed = tokenInput.safeParse(token);
  const user = await requireUser(parsed.success ? `/invite/${parsed.data}` : "/w");
  if (!parsed.success) return { error: acceptErrors.invalid };
  let slug: string | null;
  try {
    const result = await acceptInvitation(parsed.data, user.id);
    if (result.status !== "joined" && result.status !== "already_member") {
      return { error: acceptErrors[result.status] ?? acceptErrors.invalid };
    }
    slug = result.slug;
  } catch (error) {
    logFailure("acceptInviteAction failed", error);
    return { error: "You could not join right now. Try again." };
  }
  if (!slug) return { error: acceptErrors.unavailable };
  revalidatePath("/w", "layout");
  redirect(`/w/${slug}`);
}
