import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, admin, createBusiness, createUser } from "@/test/tenancy";
import { inviteTokenHash, listPendingInvitations } from "./team";
import {
  acceptInviteAction,
  createInviteAction,
  removeStaffAction,
  revokeInviteAction,
} from "./team-actions";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/site-origin", () => ({ siteOrigin: async () => "https://dealer.test" }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("redirect:/sign-in");
    return { id: session.userId, email: "person@example.test" };
  },
}));

async function outcome(promise: Promise<unknown>) {
  return promise.then(
    (value) => value,
    (reason: { digest?: string; message?: string }) => reason.digest ?? reason.message,
  );
}

async function roleOf(businessId: string, userId: string) {
  const [row] = await admin().execute<{ role: string }>(
    sql`select role from memberships where business_id = ${businessId} and user_id = ${userId}`,
  );
  return row?.role ?? null;
}

const tokenOf = (link: string) => link.split("/invite/")[1]!;

beforeEach(() => {
  session.userId = null;
});

describe("team actions", () => {
  it("send a signed-out person to sign in", async () => {
    const a = await createBusiness();
    expect(await outcome(createInviteAction(a.slug, "staff"))).toBe("redirect:/sign-in");
    expect(await outcome(removeStaffAction(a.slug, a.userId))).toBe("redirect:/sign-in");
    expect(await outcome(revokeInviteAction(a.slug, randomUUID()))).toBe("redirect:/sign-in");
    expect(await outcome(acceptInviteAction("x".repeat(43)))).toBe("redirect:/sign-in");
  });

  it("let an owner create a link that another person accepts", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const created = await createInviteAction(a.slug, "staff");
    if (!created.ok) throw new Error(created.error);
    expect(created.link).toMatch(/^https:\/\/dealer\.test\/invite\/[A-Za-z0-9_-]{43}$/);

    const joiner = await createUser();
    session.userId = joiner.id;
    expect(await outcome(acceptInviteAction(tokenOf(created.link)))).toMatch(
      new RegExp(`NEXT_REDIRECT.*/w/${a.slug}`),
    );
    expect(await roleOf(a.businessId, joiner.id)).toBe("staff");

    const other = await createUser();
    session.userId = other.id;
    expect(await acceptInviteAction(tokenOf(created.link))).toEqual({
      error: "This invite link has already been used. Ask the owner for a new one.",
    });
  });

  it("refuse bad input", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    expect(await createInviteAction(a.slug, "admin")).toMatchObject({ ok: false });
    expect(await revokeInviteAction(a.slug, "not-a-uuid")).toMatchObject({ ok: false });
    expect(await removeStaffAction(a.slug, "' or 1=1")).toMatchObject({ ok: false });
    expect(await acceptInviteAction("short")).toEqual({
      error: "This invite link is not valid. Check that you copied all of it.",
    });
  });

  it("refuse staff and people from other businesses", async () => {
    const a = await createBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const otherStaff = await addMember(a.businessId, "staff");
    const b = await createBusiness({ name: "Business B" });
    session.userId = a.userId;
    const created = await createInviteAction(a.slug, "staff");
    if (!created.ok) throw new Error(created.error);
    const [link] = await listPendingInvitations(a.businessId, a.userId);

    session.userId = staff;
    expect(await createInviteAction(a.slug, "owner")).toEqual({
      ok: false,
      error: "Only an owner can create invite links.",
    });
    expect(await revokeInviteAction(a.slug, link!.id)).toMatchObject({ ok: false });
    expect(await removeStaffAction(a.slug, otherStaff)).toMatchObject({ ok: false });

    session.userId = b.userId;
    expect(await createInviteAction(a.slug, "staff")).toMatchObject({ ok: false });
    expect(await revokeInviteAction(a.slug, link!.id)).toMatchObject({ ok: false });
    expect(await removeStaffAction(a.slug, staff)).toMatchObject({ ok: false });
    expect(await revokeInviteAction(b.slug, link!.id)).toMatchObject({ ok: false });
    expect(await removeStaffAction(b.slug, staff)).toMatchObject({ ok: false });

    expect(await roleOf(a.businessId, otherStaff)).toBe("staff");
    expect(await listPendingInvitations(a.businessId, a.userId)).toHaveLength(1);
  });

  it("let an owner revoke links and remove staff, but not owners", async () => {
    const a = await createBusiness();
    const staff = await addMember(a.businessId, "staff");
    const coOwner = await addMember(a.businessId, "owner");
    session.userId = a.userId;
    await createInviteAction(a.slug, "staff");
    const [link] = await listPendingInvitations(a.businessId, a.userId);
    expect(await revokeInviteAction(a.slug, link!.id)).toEqual({ ok: true });
    expect(await listPendingInvitations(a.businessId, a.userId)).toEqual([]);
    expect(await removeStaffAction(a.slug, staff)).toEqual({ ok: true });
    expect(await roleOf(a.businessId, staff)).toBe(null);
    expect(await removeStaffAction(a.slug, coOwner)).toMatchObject({ ok: false });
    expect(await roleOf(a.businessId, coOwner)).toBe("owner");
  });
});

describe("acceptInviteAction states", () => {
  it("sends an existing member to the workspace without using the link", async () => {
    const a = await createBusiness();
    const staff = await addMember(a.businessId, "staff");
    session.userId = a.userId;
    const created = await createInviteAction(a.slug, "owner");
    if (!created.ok) throw new Error(created.error);
    session.userId = staff;
    expect(await outcome(acceptInviteAction(tokenOf(created.link)))).toMatch(/NEXT_REDIRECT/);
    expect(await roleOf(a.businessId, staff)).toBe("staff");
    expect(await listPendingInvitations(a.businessId, a.userId)).toHaveLength(1);
  });

  it("explains expired, revoked and suspended-business links", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    const tokens: string[] = [];
    for (let index = 0; index < 3; index++) {
      const created = await createInviteAction(a.slug, "staff");
      if (!created.ok) throw new Error(created.error);
      tokens.push(tokenOf(created.link));
    }
    const [expired, revoked, suspended] = tokens as [string, string, string];
    await admin().execute(
      sql`update invitations set created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
          where token_hash = ${inviteTokenHash(expired)}`,
    );
    await admin().execute(
      sql`update invitations set revoked_at = now() where token_hash = ${inviteTokenHash(revoked)}`,
    );

    const joiner = await createUser();
    session.userId = joiner.id;
    expect(await acceptInviteAction(expired)).toEqual({
      error: "This invite link has expired. Ask the owner for a new one.",
    });
    expect(await acceptInviteAction(revoked)).toEqual({
      error: "This invite link was cancelled. Ask the owner for a new one.",
    });
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${a.businessId}`,
    );
    expect(await acceptInviteAction(suspended)).toEqual({
      error: "This business is not available right now.",
    });
    expect(await roleOf(a.businessId, joiner.id)).toBe(null);
  });

  it("caps unused links at 20 per business", async () => {
    const a = await createBusiness();
    session.userId = a.userId;
    for (let index = 0; index < 20; index++) {
      expect(await createInviteAction(a.slug, "staff")).toMatchObject({ ok: true });
    }
    expect(await createInviteAction(a.slug, "staff")).toEqual({
      ok: false,
      error: "You have 20 unused links. Revoke some before creating more.",
    });
  });
});
