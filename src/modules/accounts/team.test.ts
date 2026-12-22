import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError, withGuest } from "@/lib/tenancy";
import {
  addMember,
  admin,
  asMember,
  createBusiness as createTestBusiness,
  createUser,
  expectDatabaseError,
} from "@/test/tenancy";
import { businesses, invitations, memberships } from "./schema";
import {
  acceptInvitation,
  createInvitation,
  inviteTokenHash,
  listMembers,
  listPendingInvitations,
  newInviteToken,
  previewInvitation,
  removeStaff,
  revokeInvitation,
} from "./team";

async function roleOf(businessId: string, userId: string) {
  const [row] = await admin()
    .select({ role: memberships.role })
    .from(memberships)
    .where(sql`${memberships.businessId} = ${businessId} and ${memberships.userId} = ${userId}`);
  return row?.role ?? null;
}

describe("invite tokens", () => {
  it("are 32 random bytes and only well-formed tokens have a hash", () => {
    const token = newInviteToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newInviteToken()).not.toBe(token);
    expect(inviteTokenHash(token)).toHaveLength(32);
    expect(inviteTokenHash("short")).toBe(null);
    expect(inviteTokenHash(`${token}x`)).toBe(null);
  });
});

describe("createInvitation and acceptInvitation", () => {
  it("adds the person with the invited role, once, and stores only the hash", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const invite = await createInvitation(a.businessId, a.userId, "staff");
    const [stored] = await admin().select().from(invitations).where(eq(invitations.id, invite.id));
    expect(stored?.tokenHash.equals(inviteTokenHash(invite.token)!)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain(invite.token);
    const days = (stored!.expiresAt.getTime() - stored!.createdAt.getTime()) / 86_400_000;
    expect(days).toBeCloseTo(7, 3);

    expect(await previewInvitation(invite.token)).toEqual({
      status: "valid",
      businessName: "Business A",
      role: "staff",
    });

    const joiner = await createUser("Joiner");
    expect(await acceptInvitation(invite.token, joiner.id)).toEqual({
      status: "joined",
      slug: a.slug,
    });
    expect(await roleOf(a.businessId, joiner.id)).toBe("staff");
    // The same person opening it again goes to the workspace; anyone else is told it was used.
    expect(await acceptInvitation(invite.token, joiner.id)).toEqual({
      status: "already_member",
      slug: a.slug,
    });
    const other = await createUser("Other");
    expect(await acceptInvitation(invite.token, other.id)).toEqual({ status: "used", slug: null });
    expect(await roleOf(a.businessId, other.id)).toBe(null);
    expect(await previewInvitation(invite.token)).toEqual({
      status: "used",
      businessName: null,
      role: null,
    });
  });

  it("can invite another owner, with a link that works for 24 hours", async () => {
    const a = await createTestBusiness();
    const invite = await createInvitation(a.businessId, a.userId, "owner");
    const hours = (invite.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    const joiner = await createUser();
    await acceptInvitation(invite.token, joiner.id);
    expect(await roleOf(a.businessId, joiner.id)).toBe("owner");
  });

  it("refuses expired, revoked and unknown links, and suspended businesses", async () => {
    const a = await createTestBusiness();
    const joiner = await createUser();

    const expired = await createInvitation(a.businessId, a.userId, "staff");
    await admin()
      .update(invitations)
      .set({ expiresAt: sql`now() - interval '1 day'`, createdAt: sql`now() - interval '8 days'` })
      .where(eq(invitations.id, expired.id));
    expect((await previewInvitation(expired.token)).status).toBe("expired");
    expect((await acceptInvitation(expired.token, joiner.id)).status).toBe("expired");

    const revoked = await createInvitation(a.businessId, a.userId, "staff");
    await revokeInvitation(a.businessId, a.userId, revoked.id);
    expect((await acceptInvitation(revoked.token, joiner.id)).status).toBe("revoked");

    expect((await acceptInvitation(newInviteToken(), joiner.id)).status).toBe("invalid");
    expect((await acceptInvitation("not a token", joiner.id)).status).toBe("invalid");

    const pending = await createInvitation(a.businessId, a.userId, "staff");
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    expect(await previewInvitation(pending.token)).toEqual({
      status: "unavailable",
      businessName: null,
      role: null,
    });
    expect((await acceptInvitation(pending.token, joiner.id)).status).toBe("unavailable");
    expect(await roleOf(a.businessId, joiner.id)).toBe(null);
  });

  it("lets only one of two people use a link at the same time", async () => {
    const a = await createTestBusiness();
    const invite = await createInvitation(a.businessId, a.userId, "staff");
    const [first, second] = [await createUser(), await createUser()];
    const results = await Promise.all([
      acceptInvitation(invite.token, first.id),
      acceptInvitation(invite.token, second.id),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["joined", "used"]);
  });

  it("refuses staff and other businesses creating, listing or revoking links", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    const invite = await createInvitation(a.businessId, a.userId, "staff");

    await expect(createInvitation(a.businessId, staff, "owner")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(listPendingInvitations(a.businessId, staff)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(revokeInvitation(a.businessId, staff, invite.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(createInvitation(a.businessId, b.userId, "staff")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    // B's owner cannot revoke A's link through B's own workspace either.
    await expect(revokeInvitation(b.businessId, b.userId, invite.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await listPendingInvitations(b.businessId, b.userId)).toEqual([]);
    expect((await listPendingInvitations(a.businessId, a.userId)).map((row) => row.id)).toEqual([
      invite.id,
    ]);
  });
});

describe("invitations policies", () => {
  it("hide invitations from staff and other businesses even in raw queries", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    await createInvitation(a.businessId, a.userId, "staff");

    const ids = (tx: Parameters<Parameters<typeof withGuest>[0]>[0]["tx"]) =>
      tx.select({ id: invitations.id }).from(invitations);
    expect(
      await asMember({ businessId: a.businessId, userId: staff }, ({ tx }) => ids(tx)),
    ).toEqual([]);
    expect(await asMember(b, ({ tx }) => ids(tx))).toEqual([]);
    expect(await withGuest(({ tx }) => ids(tx))).toEqual([]);
    expect(await asMember(a, ({ tx }) => ids(tx))).toHaveLength(1);
  });

  it("never let the app read token hashes", async () => {
    const a = await createTestBusiness();
    await createInvitation(a.businessId, a.userId, "staff");
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.execute(sql`select token_hash from invitations`)),
      /permission denied/,
    );
  });

  it("do not let an owner change or restore another business's or a revoked link", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    const bInvite = await createInvitation(b.businessId, b.userId, "staff");
    const touched = await asMember(a, ({ tx }) =>
      tx.execute(
        sql`update invitations set revoked_at = now() where id = ${bInvite.id} returning id`,
      ),
    );
    expect(touched).toHaveLength(0);

    const aInvite = await createInvitation(a.businessId, a.userId, "staff");
    await revokeInvitation(a.businessId, a.userId, aInvite.id);
    const restored = await asMember(a, ({ tx }) =>
      tx.execute(
        sql`update invitations set revoked_at = null where id = ${aInvite.id} returning id`,
      ),
    );
    expect(restored).toHaveLength(0);
    expect((await previewInvitation(aInvite.token)).status).toBe("revoked");
  });

  it("refuse inserting for another business, by staff, or as accepted", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    const insert = (businessId: string, createdBy: string) =>
      sql`insert into invitations (business_id, role, token_hash, created_by)
          values (${businessId}, 'owner', ${inviteTokenHash(newInviteToken())}, ${createdBy})`;

    await expectDatabaseError(
      asMember(b, ({ tx }) => tx.execute(insert(a.businessId, b.userId))),
      /row-level security/,
    );
    await expectDatabaseError(
      asMember({ businessId: a.businessId, userId: staff }, ({ tx }) =>
        tx.execute(insert(a.businessId, staff)),
      ),
      /row-level security/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.execute(
          sql`update invitations set accepted_at = now() where business_id = ${a.businessId}`,
        ),
      ),
      /permission denied/,
    );
  });

  it("cannot be read by the Supabase data API roles", async () => {
    await expectDatabaseError(
      admin().transaction(async (tx) => {
        await tx.execute(sql`set local role anon`);
        await tx.execute(sql`select * from invitations`);
      }),
      /permission denied/,
    );
  });
});

describe("accepting, edge cases", () => {
  it("does not upgrade staff who open an owner link, and leaves the link unused", async () => {
    const a = await createTestBusiness();
    const staff = await addMember(a.businessId, "staff");
    const invite = await createInvitation(a.businessId, a.userId, "owner");
    expect(await acceptInvitation(invite.token, staff)).toEqual({
      status: "already_member",
      slug: a.slug,
    });
    expect(await roleOf(a.businessId, staff)).toBe("staff");
    expect((await previewInvitation(invite.token)).status).toBe("valid");
  });

  it("does not let removed staff join again with a link they opened earlier", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    const staff = await addMember(a.businessId, "staff");
    const links = [
      await createInvitation(a.businessId, a.userId, "owner"),
      await createInvitation(a.businessId, a.userId, "staff"),
    ];
    const elsewhere = await createInvitation(b.businessId, b.userId, "staff");
    for (const link of links) {
      expect((await acceptInvitation(link.token, staff)).status).toBe("already_member");
    }
    await removeStaff(a.businessId, a.userId, staff);
    for (const link of links) {
      expect((await acceptInvitation(link.token, staff)).status).toBe("revoked");
    }
    expect(await roleOf(a.businessId, staff)).toBeNull();
    // Another business's links, and links made afterwards, still work.
    expect((await previewInvitation(elsewhere.token)).status).toBe("valid");
    const fresh = await createInvitation(a.businessId, a.userId, "staff");
    expect((await acceptInvitation(fresh.token, staff)).status).toBe("joined");
  });

  it("adds a member of another business only with the invited role", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const b = await createTestBusiness({ name: "Business B" });
    const invite = await createInvitation(a.businessId, a.userId, "staff");
    await acceptInvitation(invite.token, b.userId);
    expect(await roleOf(a.businessId, b.userId)).toBe("staff");
    expect(await roleOf(b.businessId, b.userId)).toBe("owner");
  });

  it("handles one person using two links at once", async () => {
    const a = await createTestBusiness();
    const [first, second] = [
      await createInvitation(a.businessId, a.userId, "staff"),
      await createInvitation(a.businessId, a.userId, "staff"),
    ];
    const joiner = await createUser();
    const results = await Promise.all([
      acceptInvitation(first.token, joiner.id),
      acceptInvitation(second.token, joiner.id),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["already_member", "joined"]);
  });

  it("refuses a signed-out caller of the accept function", async () => {
    const a = await createTestBusiness();
    const invite = await createInvitation(a.businessId, a.userId, "staff");
    await expectDatabaseError(
      withGuest(({ tx }) =>
        tx.execute(sql`select * from app.accept_invitation(${inviteTokenHash(invite.token)})`),
      ),
      /no_user/,
    );
  });

  it("shows nothing from the team functions with a forged business setting", async () => {
    const a = await createTestBusiness();
    const outsider = await createUser();
    const run = (userId: string | null) =>
      withGuest(async ({ tx }) => {
        await tx.execute(sql`select set_config('app.business_id', ${a.businessId}, true)`);
        if (userId) await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
        const members = await tx.execute(sql`select * from app.business_members()`);
        const [owner] = await tx.execute<{ owner: boolean }>(
          sql`select app.is_current_owner() as owner`,
        );
        return { members: members.length, owner: owner!.owner };
      });
    expect(await run(outsider.id)).toEqual({ members: 0, owner: false });
    expect(await run(null)).toEqual({ members: 0, owner: false });
  });
});

describe("listMembers and removeStaff", () => {
  it("lists only this business's members, owners first", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    const members = await listMembers(a.businessId, staff);
    expect(members.map((member) => [member.userId, member.role])).toEqual([
      [a.userId, "owner"],
      [staff, "staff"],
    ]);
    expect(members.map((member) => member.userId)).not.toContain(b.userId);
    await expect(listMembers(a.businessId, b.userId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("lets an owner remove staff but never an owner", async () => {
    const a = await createTestBusiness();
    const staff = await addMember(a.businessId, "staff");
    const coOwner = await addMember(a.businessId, "owner");
    await expect(removeStaff(a.businessId, a.userId, coOwner)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await removeStaff(a.businessId, a.userId, staff);
    expect(await roleOf(a.businessId, staff)).toBe(null);
    expect(await roleOf(a.businessId, coOwner)).toBe("owner");
  });

  it("refuses staff and other businesses removing members", async () => {
    const a = await createTestBusiness({ name: "Business A" });
    const staff = await addMember(a.businessId, "staff");
    const otherStaff = await addMember(a.businessId, "staff");
    const b = await createTestBusiness({ name: "Business B" });
    await expect(removeStaff(a.businessId, staff, otherStaff)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(removeStaff(b.businessId, b.userId, staff)).rejects.toBeInstanceOf(NotFoundError);
    // Raw delete of another business's staff, as A's owner: nothing happens.
    const bStaff = await addMember(b.businessId, "staff");
    const crossDeleted = await asMember(a, ({ tx }) =>
      tx
        .delete(memberships)
        .where(eq(memberships.userId, bStaff))
        .returning({ id: memberships.id }),
    );
    expect(crossDeleted).toEqual([]);
    expect(await roleOf(b.businessId, bStaff)).toBe("staff");
    // Raw delete as staff: the policy refuses it too.
    const deleted = await asMember({ businessId: a.businessId, userId: staff }, ({ tx }) =>
      tx
        .delete(memberships)
        .where(eq(memberships.userId, otherStaff))
        .returning({ id: memberships.id }),
    );
    expect(deleted).toEqual([]);
    expect(await roleOf(a.businessId, otherStaff)).toBe("staff");
  });
});
