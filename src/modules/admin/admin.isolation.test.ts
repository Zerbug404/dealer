import { randomUUID } from "node:crypto";
import { eq, sql, type SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ForbiddenError,
  NotFoundError,
  withAdmin,
  withUser,
  type AdminSession,
} from "@/lib/tenancy";
import { businesses } from "@/modules/accounts/schema";
import { order } from "@/test/orders";
import {
  addMember,
  admin,
  asGuest,
  asMember,
  createBusiness,
  createUser,
  expectDatabaseError,
  makeAdmin,
  addProductPhoto,
} from "@/test/tenancy";
import {
  countWaitingStores,
  getAdminOverview,
  getBusinessForAdmin,
  listAuditLog,
  listBusinesses,
  overviewRows,
  readAdminOverview,
} from "./queries";

// Platform admin (migration 0021, decision 0013): only people in platform_admins, with
// two-step sign-in, reach businesses, and only through the app.admin_* functions.

const session = vi.hoisted(() => ({
  current: null as { id: string; email: string; sessionId: string; twoStep: boolean } | null,
}));
vi.mock("@/lib/auth", () => ({ getAdminSession: async () => session.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
// The photos whose resized copies would be cleared.
const closed = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/photo-cache", () => ({
  closePhotosLater: async (find: () => Promise<string[]> | string[]) =>
    void closed.push(...(await find())),
}));

const setStatus = async (input: unknown) =>
  (await import("./actions")).setBusinessStatusAction(input as never);

async function createAdmin(name = "Platform admin") {
  const user = await createUser(name);
  return { ...(await makeAdmin(user.id)), email: `${user.id}@example.test` };
}

const statusOf = async (businessId: string) =>
  (await admin().select().from(businesses).where(eq(businesses.id, businessId)))[0]!.status;

const auditOf = async (businessId: string) => [
  ...(await admin().execute<{ action: string; reason: string; actor: string }>(
    sql`select action, reason, actor_user_id as actor from audit_log
      where business_id = ${businessId} order by occurred_at`,
  )),
];

type Business = Awaited<ReturnType<typeof createBusiness>>;
let staff: Awaited<ReturnType<typeof createAdmin>>;
let a: Business;

beforeEach(async () => {
  staff = await createAdmin();
  a = await createBusiness({ name: "Asha Imports" });
  session.current = null;
});

describe("who can use the admin functions", () => {
  const calls = (businessId: string): [string, SQL][] => [
    ["admin_businesses", sql`select * from app.admin_businesses('', null, 25, 0)`],
    ["admin_business_counts", sql`select * from app.admin_business_counts('')`],
    ["admin_business", sql`select * from app.admin_business(${businessId})`],
    ["admin_business_members", sql`select * from app.admin_business_members(${businessId})`],
    [
      "admin_set_business_status",
      sql`select app.admin_set_business_status(${businessId}, 'suspended', 'Test')`,
    ],
    ["admin_audit_log", sql`select * from app.admin_audit_log(null, 25, 0)`],
    ["admin_access_log", sql`select * from app.admin_access_log(25, 0)`],
    ["admin_decide_store", sql`select app.admin_decide_store(${businessId}, 'open', null)`],
    ["admin_invite_seller", sql`select app.admin_invite_seller('seller@example.test')`],
    ["admin_withdraw_invitation", sql`select app.admin_withdraw_invitation(${businessId})`],
    ["admin_seller_invitations", sql`select * from app.admin_seller_invitations(25, 0)`],
  ];

  it("refuses owners, people with no business and guests in the database", async () => {
    const nobody = await createUser();
    for (const [, call] of calls(a.businessId)) {
      await expectDatabaseError(
        asMember(a, ({ tx }) => tx.execute(call)),
        /not a platform admin/,
      );
      await expectDatabaseError(
        withUser(nobody.id, ({ tx }) => tx.execute(call)),
        /not a platform admin/,
      );
      await expectDatabaseError(
        asGuest((tx) => tx.execute(call)),
        /not a platform admin/,
      );
    }
    expect(await statusOf(a.businessId)).toBe("active");
    expect(await auditOf(a.businessId)).toEqual([]);
  });

  it("keeps both tables and the internal functions out of reach, even for an admin", async () => {
    for (const statement of [
      sql`select 1 from platform_admins`,
      sql`insert into platform_admins (user_id) values (${a.userId})`,
      sql`select 1 from audit_log`,
      sql`delete from audit_log`,
      sql`update platform_admins set level = 'super'`,
      sql`select 1 from admin_access_log`,
      sql`select app.require_platform_admin()`,
      sql`select app.require_super_admin()`,
    ]) {
      await expectDatabaseError(
        withAdmin(staff, ({ tx }) => tx.execute(statement)),
        /permission denied/,
      );
    }
  });

  it("gives an admin no rows of any business outside the functions", async () => {
    const rows = await withAdmin(staff, ({ tx }) => tx.execute(sql`select 1 from businesses`));
    expect(rows).toHaveLength(0);
  });

  it("refuses an admin in the database when the code skipped withAdmin", async () => {
    for (const [, call] of calls(a.businessId)) {
      await expectDatabaseError(
        withUser(staff.id, ({ tx }) => tx.execute(call)),
        /two-step sign-in required/,
      );
    }
  });

  it("refuses every read without two-step sign-in, and to people who are not admins", async () => {
    for (const read of [
      (who: AdminSession) => listBusinesses(who, {}),
      (who: AdminSession) => countWaitingStores(who),
      (who: AdminSession) => getAdminOverview(who),
      (who: AdminSession) => getBusinessForAdmin(who, a.businessId),
      (who: AdminSession) => listAuditLog(who),
    ]) {
      await expect(read({ ...staff, twoStep: false })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        read({ id: a.userId, sessionId: randomUUID(), twoStep: true }),
      ).rejects.toBeInstanceOf(NotFoundError);
    }
  });

  it("ends access as soon as the person is removed", async () => {
    await admin().execute(sql`delete from platform_admins where user_id = ${staff.id}`);
    await expect(listBusinesses(staff, {})).rejects.toBeInstanceOf(NotFoundError);
  });

  it("closes every function to the Supabase API roles, and the internal ones to the app", async () => {
    const rows = await admin().execute<{ name: string; api: boolean; app: boolean }>(sql`
      select p.proname as name,
        has_function_privilege('service_role', p.oid, 'execute')
          or has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute') as api,
        has_function_privilege('dealer_app', p.oid, 'execute') as app
      from pg_proc p
      where p.pronamespace = 'app'::regnamespace
        and (p.proname like 'admin\\_%' or p.proname like '%platform_admin'
            or p.proname in ('keep_audit_log', 'my_admin_level', 'require_super_admin',
              'protect_founder', 'log_admin_access'))`);
    expect(rows).toHaveLength(20);
    expect(rows.filter((row) => row.api)).toEqual([]);
    expect(
      rows
        .filter((row) => !row.app)
        .map((row) => row.name)
        .sort(),
    ).toEqual([
      "admin_business_matches",
      "keep_audit_log",
      "log_admin_access",
      "protect_founder",
      "require_platform_admin",
      "require_super_admin",
    ]);
  });

  it("needs two-step sign-in and a platform admin", async () => {
    await expect(withAdmin({ ...staff, twoStep: false }, async () => "ran")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(
      withAdmin({ id: a.userId, sessionId: randomUUID(), twoStep: true }, async () => "ran"),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("an admin who also owns a business", () => {
  const ownName = () =>
    asMember(a, async ({ tx }) => (await tx.select().from(businesses)).map((row) => row.name));

  let owner: Awaited<ReturnType<typeof makeAdmin>>;
  beforeEach(async () => {
    owner = await makeAdmin(a.userId);
  });

  it("keeps the two roles apart", async () => {
    const other = await createBusiness({ name: "Bandula Stores" });
    // As the owner: their own business only, with no code needed.
    expect(await ownName()).toEqual(["Asha Imports"]);
    await expectDatabaseError(
      asMember(a, ({ tx }) => tx.execute(sql`select * from app.admin_businesses('', null, 25, 0)`)),
      /two-step sign-in required/,
    );
    await expect(
      asMember({ businessId: other.businessId, userId: a.userId }, async () => "ran"),
    ).rejects.toBeInstanceOf(NotFoundError);
    // As an admin: the admin functions, with a code only.
    await expect(listBusinesses({ ...owner, twoStep: false }, {})).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const found = await listBusinesses(owner, { search: other.slug });
    expect(found.rows.map((row) => row.id)).toEqual([other.businessId]);
  });

  it("keeps the business when the admin role ends", async () => {
    await admin().execute(sql`delete from platform_admins where user_id = ${a.userId}`);
    expect(await ownName()).toEqual(["Asha Imports"]);
    await expect(listBusinesses(owner, {})).rejects.toBeInstanceOf(NotFoundError);
  });

  it("keeps the admin role while their own business is suspended", async () => {
    session.current = owner;
    const change = (status: string) =>
      setStatus({ businessId: a.businessId, status, reason: "Test" });
    expect(await change("suspended")).toEqual({ ok: true, changed: true });
    await expect(ownName()).rejects.toBeInstanceOf(NotFoundError);
    expect(await change("active")).toEqual({ ok: true, changed: true });
    expect(await ownName()).toEqual(["Asha Imports"]);
  });
});

describe("reading businesses", () => {
  it("finds a business by name, address or owner email, whatever the case", async () => {
    const other = await createBusiness({ name: "Bandula 100% Stores" });
    const names = async (search: string) =>
      (await listBusinesses(staff, { search })).rows.map((row) => row.id);
    expect(await names(a.slug.toUpperCase())).toEqual([a.businessId]);
    expect(await names(` ${a.userId}@EXAMPLE.test `)).toEqual([a.businessId]);
    expect(await names("ASHA IMP")).toContain(a.businessId);
    // % and _ are plain characters, not wildcards.
    expect(await names("100% st")).toContain(other.businessId);
    expect(await names("100% st")).not.toContain(a.businessId);
    expect(await names("a%i")).not.toContain(a.businessId);
  });

  it("does not find a business by a staff member's email", async () => {
    const member = await addMember(a.businessId, "staff");
    expect((await listBusinesses(staff, { search: `${member}@example.test` })).rows).toEqual([]);
  });

  it("counts each status for the search and lists one status", async () => {
    await admin()
      .update(businesses)
      .set({ status: "suspended" })
      .where(eq(businesses.id, a.businessId));
    const suspended = await listBusinesses(staff, { search: a.slug, status: "suspended" });
    expect(suspended.counts).toEqual({ active: 0, suspended: 1, waiting: 0 });
    expect(suspended.rows).toHaveLength(1);
    expect((await listBusinesses(staff, { search: a.slug, status: "active" })).rows).toEqual([]);
  });

  it("shows counts and members, and nothing about prices, orders or customers", async () => {
    const member = await addMember(a.businessId, "staff");
    await order(a);
    const detail = await getBusinessForAdmin(staff, a.businessId);
    expect(detail).toMatchObject({ name: "Asha Imports", orders: 1, bills: 0, products: 0 });
    expect(detail.lastOrderAt).toBeInstanceOf(Date);
    expect(detail.members.map((item) => [item.userId, item.role])).toEqual([
      [a.userId, "owner"],
      [member, "staff"],
    ]);
    const [row] = (await listBusinesses(staff, { search: a.slug })).rows;
    expect(row).toMatchObject({ recentOrders: 1, ownerEmail: `${a.userId}@example.test` });
    expect(JSON.stringify([detail, row])).not.toMatch(/Nimal|94771234567|Lamp|2039/);
  });

  it("gives the Overview waiting stores, open stores and unused invitations, past 100 rows", async () => {
    // One snapshot that is rolled back, so tests running beside this one neither change the
    // totals nor see 205 more businesses.
    const undo = new Error("undo");
    const reading = admin().transaction(
      async (tx) => {
        await tx.execute(sql`select set_config('app.user_id', ${staff.id}, true),
          set_config('app.session_id', ${staff.sessionId}, true),
          set_config('app.two_step', 'on', true)`);
        const before = await readAdminOverview(tx);
        const add = (name: string, state: string, more: { status?: string; asked?: string } = {}) =>
          tx.execute(sql`
            insert into businesses
              (name, slug, business_type, city, whatsapp, store_state, status, store_requested_at)
            select ${name}, 'o-' || left(gen_random_uuid()::text, 23), 'other', 'Kandy',
              '+94771234567', ${state}, ${more.status ?? "active"}, ${more.asked ?? null}
            from generate_series(1, ${name === "Open" ? 205 : 1}::int)`);
        await add("Second", "waiting", { asked: "2001-01-02" });
        await add("First", "waiting", { asked: "2001-01-01" });
        await add("Open", "open");
        await add("Closed", "closed");
        await add("Suspended", "open", { status: "suspended" });
        await add("Suspended", "waiting", { status: "suspended", asked: "2000-01-01" });
        await tx.execute(sql`
          insert into seller_invitations (email, invited_by, withdrawn_at)
          select gen_random_uuid() || '@example.test', ${staff.id},
            case when n > 205 then now() end
          from generate_series(1, 207) n`);

        const after = await readAdminOverview(tx);
        expect(after.waiting.rows.slice(0, 2).map((row) => row.name)).toEqual(["First", "Second"]);
        expect(after.waiting.total).toBe(before.waiting.total + 2);
        expect(after.open.rows.map((row) => row.name)).toEqual(Array(overviewRows).fill("Open"));
        expect(after.open.total).toBe(before.open.total + 205);
        expect(after.unusedInvitations).toBe(before.unusedInvitations + 205);
        throw undo;
      },
      { isolationLevel: "repeatable read" },
    );
    await expect(reading).rejects.toBe(undo);
  });

  it("treats an unknown or malformed id as not found", async () => {
    for (const id of ["00000000-0000-4000-8000-000000000000", "nope"]) {
      await expect(getBusinessForAdmin(staff, id)).rejects.toBeInstanceOf(NotFoundError);
    }
  });
});

describe("setBusinessStatusAction", () => {
  it("clears the photos of the suspended business only, and none when restoring", async () => {
    session.current = staff;
    const other = await createBusiness({ name: "Other" });
    const photo = await addProductPhoto(a.businessId);
    await addProductPhoto(other.businessId);
    closed.length = 0;
    const input = { businessId: a.businessId, status: "suspended", reason: "Test" };
    await setStatus(input);
    await vi.waitFor(() => expect(closed).toEqual([photo]));
    await setStatus(input);
    await setStatus({ ...input, status: "active" });
    expect(closed).toHaveLength(1);
  });

  it("suspends and restores, and records who and why each time", async () => {
    session.current = staff;
    const suspend = { businessId: a.businessId, status: "suspended", reason: "  Fake goods  " };
    expect(await setStatus(suspend)).toEqual({ ok: true, changed: true });
    expect(await statusOf(a.businessId)).toBe("suspended");
    // A second click changes and records nothing.
    expect(await setStatus(suspend)).toEqual({ ok: true, changed: false });
    expect(
      await setStatus({ businessId: a.businessId, status: "active", reason: "Resolved" }),
    ).toEqual({ ok: true, changed: true });
    expect(await statusOf(a.businessId)).toBe("active");
    expect(await auditOf(a.businessId)).toEqual([
      { action: "business_suspended", reason: "Fake goods", actor: staff.id },
      { action: "business_restored", reason: "Resolved", actor: staff.id },
    ]);
    const other = await createBusiness({ name: "Other" });
    await setStatus({ businessId: other.businessId, status: "suspended", reason: "Other" });
    const log = await listAuditLog(staff, { businessId: a.businessId });
    expect(log.total).toBe(2);
    expect(log.rows.map((row) => row.action)).toEqual(["business_restored", "business_suspended"]);
    expect(log.rows[0]).toMatchObject({
      actorName: "Platform admin",
      businessName: "Asha Imports",
    });
  });

  it("records one entry when two admins suspend at the same moment", async () => {
    session.current = staff;
    const input = { businessId: a.businessId, status: "suspended", reason: "Test" };
    const results = await Promise.all([setStatus(input), setStatus(input)]);
    expect(results.map((result) => result.ok && result.changed).sort()).toEqual([false, true]);
    expect(await auditOf(a.businessId)).toHaveLength(1);
  });

  it("removes control and direction characters from the reason and the search", async () => {
    session.current = staff;
    const input = {
      businessId: a.businessId,
      status: "suspended",
      reason: "Fa\u0000ke\u202e goods",
    };
    expect(await setStatus(input)).toMatchObject({ ok: true });
    expect((await auditOf(a.businessId))[0]?.reason).toBe("Fake goods");
    expect((await listBusinesses(staff, { search: `${a.slug}\u0000` })).rows).toHaveLength(1);
  });

  it("refuses anyone else and changes nothing", async () => {
    const input = { businessId: a.businessId, status: "suspended", reason: "Test" };
    for (const current of [
      null,
      { ...staff, twoStep: false },
      { id: a.userId, email: "", sessionId: randomUUID(), twoStep: true },
    ]) {
      session.current = current;
      expect(await setStatus(input)).toMatchObject({ ok: false });
    }
    expect(await statusOf(a.businessId)).toBe("active");
    expect(await auditOf(a.businessId)).toEqual([]);
  });

  it("needs a reason of 1 to 500 characters and a known business", async () => {
    session.current = staff;
    const input = { businessId: a.businessId, status: "suspended", reason: "Test" };
    for (const bad of [
      { ...input, reason: "   " },
      { ...input, reason: "x".repeat(501) },
      { ...input, status: "deleted" },
      { ...input, businessId: "nope" },
      { ...input, businessId: "00000000-0000-4000-8000-000000000000" },
      null,
    ]) {
      expect(await setStatus(bad)).toMatchObject({ ok: false });
    }
    // The database refuses an empty reason too, and then changes nothing.
    await expectDatabaseError(
      withAdmin(staff, ({ tx }) =>
        tx.execute(sql`select app.admin_set_business_status(${a.businessId}, 'suspended', ' ')`),
      ),
      /check constraint/,
    );
    expect(await statusOf(a.businessId)).toBe("active");
  });
});

it("never changes or removes an audit row, even for the table's owner", async () => {
  session.current = staff;
  await setStatus({ businessId: a.businessId, status: "suspended", reason: "Test" });
  for (const statement of [
    sql`update audit_log set reason = 'Other'`,
    sql`delete from audit_log`,
    sql`truncate audit_log`,
  ]) {
    await expectDatabaseError(admin().execute(statement), /append-only/);
  }
  expect(await auditOf(a.businessId)).toHaveLength(1);
});
