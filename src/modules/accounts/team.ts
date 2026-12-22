import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { NotFoundError, withBusiness, withGuest, withUser } from "@/lib/tenancy";
import { invitations, memberships, type Role } from "./schema";

// Team: members, invite links (docs/specs/M0-foundation.md) and removing staff.

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

/** At most this many unused, unexpired links per business. */
export const maxLiveInvitations = 20;

export class InvitationLimitError extends Error {
  constructor() {
    super("Too many unused invite links.");
    this.name = "InvitationLimitError";
  }
}

/** A new invite token: 32 random bytes, base64url. Only its hash is stored. */
export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The stored form of a token, or null for anything that is not a token we could have made. */
export function inviteTokenHash(token: string): Buffer | null {
  if (!tokenPattern.test(token)) return null;
  return createHash("sha256").update(token).digest();
}

export type Member = {
  userId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  role: Role;
  joinedAt: Date;
};

/** Everyone in the business, owners first. Any member can see the team. */
export function listMembers(businessId: string, userId: string): Promise<Member[]> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const rows = await tx.execute<{
      user_id: string;
      name: string;
      email: string | null;
      avatar_url: string | null;
      role: Role;
      joined_at: string | Date;
    }>(sql`select * from app.business_members()`);
    return rows.map((row) => ({
      userId: row.user_id,
      name: row.name,
      email: row.email,
      avatarUrl: row.avatar_url,
      role: row.role,
      joinedAt: new Date(row.joined_at),
    }));
  });
}

/** Creates an invite link for a role. Owners only. Returns the token, shown once. */
export function createInvitation(businessId: string, userId: string, role: Role) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      // A cap on live links, so a lost owner session cannot hand out unlimited access.
      const [live] = await tx.execute<{ count: number }>(
        sql`select count(*)::int as count from invitations
            where business_id = ${businessId} and accepted_at is null and revoked_at is null
              and expires_at > now()`,
      );
      if (live!.count >= maxLiveInvitations) throw new InvitationLimitError();
      const token = newInviteToken();
      // Only these columns: the rest keep their defaults (the app has no grant on them).
      const [row] = await tx.execute<{ id: string; expires_at: string | Date }>(
        sql`insert into invitations (business_id, role, token_hash, created_by)
            values (${businessId}, ${role}, ${inviteTokenHash(token)}, ${userId})
            returning id, expires_at`,
      );
      return { id: row!.id, token, role, expiresAt: new Date(row!.expires_at) };
    },
    { requireRole: "owner" },
  );
}

/** Links that can still be used, newest first. Owners only. */
export function listPendingInvitations(businessId: string, userId: string) {
  return withBusiness(
    businessId,
    userId,
    ({ tx }) =>
      tx
        .select({
          id: invitations.id,
          role: invitations.role,
          expiresAt: invitations.expiresAt,
          createdAt: invitations.createdAt,
        })
        .from(invitations)
        .where(
          and(
            eq(invitations.businessId, businessId),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, sql`now()`),
          ),
        )
        .orderBy(desc(invitations.createdAt)),
    { requireRole: "owner" },
  );
}

/** Stops a link from working. Owners only; an id from another business is not found. */
export function revokeInvitation(businessId: string, userId: string, invitationId: string) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const updated = await tx
        .update(invitations)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(invitations.id, invitationId),
            eq(invitations.businessId, businessId),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id });
      if (updated.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}

/**
 * Removes a staff member. Owners only; owners cannot be removed. Every unused invite
 * link stops working too: someone who opened one while they were a member did not use it
 * up, so they could join again with it, even as an owner.
 */
export function removeStaff(businessId: string, userId: string, memberUserId: string) {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const removed = await tx
        .delete(memberships)
        .where(
          and(
            eq(memberships.businessId, businessId),
            eq(memberships.userId, memberUserId),
            eq(memberships.role, "staff"),
          ),
        )
        .returning({ id: memberships.id });
      if (removed.length === 0) throw new NotFoundError();
      await tx
        .update(invitations)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(invitations.businessId, businessId),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        );
    },
    { requireRole: "owner" },
  );
}

export type InvitationStatus = "valid" | "expired" | "used" | "revoked" | "unavailable" | "invalid";

export type InvitationPreview =
  | { status: "valid"; businessName: string; role: Role }
  | { status: Exclude<InvitationStatus, "valid">; businessName: null; role: null };

/** What the invite page shows. The business name and role only for a link that still works. */
export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const hash = inviteTokenHash(token);
  if (!hash) return { status: "invalid", businessName: null, role: null };
  return withGuest(async ({ tx }) => {
    const [row] = await tx.execute<{
      status: InvitationStatus;
      business_name: string | null;
      role: Role | null;
    }>(sql`select * from app.invitation_preview(${hash})`);
    if (row!.status === "valid" && row!.business_name && row!.role) {
      return { status: "valid", businessName: row!.business_name, role: row!.role };
    }
    const status = row!.status === "valid" ? "invalid" : row!.status;
    return { status, businessName: null, role: null };
  });
}

export type AcceptStatus = Exclude<InvitationStatus, "valid"> | "joined" | "already_member";

/** Joins the business for the signed-in person. Returns the store address when they are in. */
export async function acceptInvitation(
  token: string,
  userId: string,
): Promise<{ status: AcceptStatus; slug: string | null }> {
  const hash = inviteTokenHash(token);
  if (!hash) return { status: "invalid", slug: null };
  return withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ status: AcceptStatus; slug: string | null }>(
      sql`select * from app.accept_invitation(${hash})`,
    );
    return { status: row!.status, slug: row!.slug };
  });
}
