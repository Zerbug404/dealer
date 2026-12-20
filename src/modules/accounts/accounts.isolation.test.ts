import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { businesses, memberships, users } from "@/modules/accounts/schema";
import {
  addMember,
  admin,
  asGuest,
  asMember,
  createBusiness,
  createUser,
  expectDatabaseError,
} from "@/test/tenancy";

// Cross-business tests for M0 tables (docs/rules/tenancy.md, rule 6).

describe("businesses", () => {
  it("a member sees only their own business", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const visible = await asMember(a, ({ tx }) =>
      tx.select({ id: businesses.id }).from(businesses),
    );
    expect(visible).toEqual([{ id: a.businessId }]);
    const other = await asMember(a, ({ tx }) =>
      tx.select().from(businesses).where(eq(businesses.id, b.businessId)),
    );
    expect(other).toEqual([]);
  });

  it("a member cannot update another business", async () => {
    const a = await createBusiness();
    const b = await createBusiness({ name: "Business B" });
    const updated = await asMember(a, ({ tx }) =>
      tx
        .update(businesses)
        .set({ name: "Changed" })
        .where(eq(businesses.id, b.businessId))
        .returning(),
    );
    expect(updated).toEqual([]);
    const [row] = await admin()
      .select({ name: businesses.name })
      .from(businesses)
      .where(eq(businesses.id, b.businessId));
    expect(row?.name).toBe("Business B");
  });

  it("a member can update their own business details but not counters or status", async () => {
    const a = await createBusiness();
    await asMember(a, ({ tx }) =>
      tx.update(businesses).set({ city: "Colombo" }).where(eq(businesses.id, a.businessId)),
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.update(businesses).set({ status: "suspended" }).where(eq(businesses.id, a.businessId)),
      ),
      /permission denied/,
    );
  });

  it("the app cannot create or delete businesses directly", async () => {
    const a = await createBusiness();
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.insert(businesses).values({ slug: "sneaky", name: "Sneaky", businessType: "other" }),
      ),
      /permission denied/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.delete(businesses).where(eq(businesses.id, a.businessId))),
      /permission denied/,
    );
  });

  it("without a business set, the app sees no businesses", async () => {
    await createBusiness();
    const rows = await asGuest((tx) => tx.select().from(businesses));
    expect(rows).toEqual([]);
  });
});

describe("memberships", () => {
  it("a member sees only memberships of their own business", async () => {
    const a = await createBusiness();
    await createBusiness();
    const rows = await asMember(a, ({ tx }) =>
      tx.select({ businessId: memberships.businessId }).from(memberships),
    );
    expect(rows).toEqual([{ businessId: a.businessId }]);
  });

  it("the app cannot add, change or remove members directly, in any business", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const staffId = await addMember(a.businessId, "staff");
    const staff = { businessId: a.businessId, userId: staffId };
    const stranger = await createUser();

    await expectDatabaseError(
      asMember(staff, ({ tx }) =>
        tx.update(memberships).set({ role: "owner" }).where(eq(memberships.userId, staffId)),
      ),
      /permission denied/,
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx
          .insert(memberships)
          .values({ businessId: b.businessId, userId: stranger.id, role: "owner" }),
      ),
      /permission denied/,
    );
    // Since 0006 owners may delete staff rows; staff deleting anything removes nothing.
    const deleted = await asMember(staff, ({ tx }) =>
      tx
        .delete(memberships)
        .where(eq(memberships.businessId, a.businessId))
        .returning({ id: memberships.id }),
    );
    expect(deleted).toEqual([]);
  });

  it("without a business set, the app sees no memberships", async () => {
    await createBusiness();
    const rows = await asGuest((tx) => tx.select().from(memberships));
    expect(rows).toEqual([]);
  });
});

describe("forged business setting", () => {
  it("setting another business id inside a transaction shows none of its data", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const seen = await asMember(a, async ({ tx }) => {
      await tx.execute(sql`select set_config('app.business_id', ${b.businessId}, true)`);
      return tx.select({ id: businesses.id }).from(businesses);
    });
    expect(seen).toEqual([]);
  });

  it("setting another business id shows none of its members", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const seen = await asMember(a, async ({ tx }) => {
      await tx.execute(sql`select set_config('app.business_id', ${b.businessId}, true)`);
      return tx.select({ userId: memberships.userId }).from(memberships);
    });
    expect(seen).toEqual([]);
  });

  it("a forged business setting without a user shows nothing", async () => {
    const b = await createBusiness();
    const seen = await asGuest(async (tx) => {
      await tx.execute(sql`select set_config('app.business_id', ${b.businessId}, true)`);
      return {
        businesses: await tx.select().from(businesses),
        memberships: await tx.select().from(memberships),
      };
    });
    expect(seen).toEqual({ businesses: [], memberships: [] });
  });
});

describe("users", () => {
  it("a person sees only their own user row", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    const rows = await asMember(a, ({ tx }) => tx.select({ id: users.id }).from(users));
    expect(rows).toEqual([{ id: a.userId }]);
    const updated = await asMember(a, ({ tx }) =>
      tx.update(users).set({ name: "Changed" }).where(eq(users.id, b.userId)).returning(),
    );
    expect(updated).toEqual([]);
  });

  it("without a user set, the app sees no users", async () => {
    await createBusiness();
    const rows = await asGuest((tx) => tx.select().from(users));
    expect(rows).toEqual([]);
  });

  it("a person can change their name but not their email", async () => {
    const a = await createBusiness();
    await asMember(a, ({ tx }) =>
      tx.update(users).set({ name: "New name" }).where(eq(users.id, a.userId)),
    );
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.update(users).set({ email: "taken@example.test" }).where(eq(users.id, a.userId)),
      ),
      /permission denied/,
    );
  });

  it("the app cannot create users directly", async () => {
    const a = await createBusiness();
    await expectDatabaseError(
      asMember(a, ({ tx }) =>
        tx.execute(sql`insert into users (id, email) values (gen_random_uuid(), 'x@example.test')`),
      ),
      /permission denied/,
    );
  });
});
