import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withAdmin } from "@/lib/tenancy";
import { admin, createBusiness, createUser, expectDatabaseError } from "@/test/tenancy";
import { setBusinessStatusAction } from "./actions";
import { getBusinessForAdmin, listBusinesses } from "./queries";

// Admin levels, founder protection and the access log (migration 0025, decision 0014).

const session = vi.hoisted(() => ({
  current: null as { id: string; email: string; twoStep: boolean } | null,
}));
vi.mock("@/lib/auth", () => ({ getAdminSession: async () => session.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const run = (statement: ReturnType<typeof sql>) => admin().execute(statement);

async function createAdmin(level: "super" | "restricted") {
  const user = await createUser(`${level} admin`);
  await run(sql`insert into platform_admins (user_id, level) values (${user.id}, ${level})`);
  return { id: user.id, email: "", twoStep: true };
}

const logOf = async (userId: string) => [
  ...(await run(sql`
    select change, old_level, new_level, is_founder, actor_user_id, database_role, reason
    from admin_access_log where subject_user_id = ${userId} order by occurred_at`)),
];

describe("a restricted admin", () => {
  it("can look but not suspend, in the action and in the database", async () => {
    const staff = await createAdmin("restricted");
    const shop = await createBusiness({ name: "Asha Imports" });
    expect((await listBusinesses(staff, { search: shop.slug })).rows).toHaveLength(1);
    expect((await getBusinessForAdmin(staff, shop.businessId)).canChangeStatus).toBe(false);

    session.current = staff;
    const input = { businessId: shop.businessId, status: "suspended", reason: "Test" } as const;
    expect(await setBusinessStatusAction(input)).toEqual({
      ok: false,
      error: "Only a super admin can suspend or restore a business.",
    });
    for (const call of [
      sql`select app.admin_set_business_status(${shop.businessId}, 'suspended', 'Test')`,
      sql`select * from app.admin_access_log(25, 0)`,
    ]) {
      await expectDatabaseError(
        withAdmin(staff, ({ tx }) => tx.execute(call)),
        /super admin required/,
      );
    }
    const [row] = await run(sql`select status from businesses where id = ${shop.businessId}`);
    expect(row).toEqual({ status: "active" });
  });

  it("is what someone becomes when no level is given", async () => {
    const user = await createUser();
    await run(sql`insert into platform_admins (user_id) values (${user.id})`);
    const level = await withAdmin({ id: user.id, twoStep: true }, async (context) => context.level);
    expect(level).toBe("restricted");
  });
});

describe("the founder", () => {
  let founder: { id: string };

  // Every other test file shares this database, and there is only one founder in it.
  beforeEach(async () => {
    await run(sql`alter table platform_admins disable trigger platform_admins_protect_founder`);
    await run(sql`delete from platform_admins where is_founder`);
    await run(sql`alter table platform_admins enable trigger platform_admins_protect_founder`);
    founder = await createUser("Founder");
    await run(
      sql`insert into platform_admins (user_id, level, is_founder) values (${founder.id}, 'super', true)`,
    );
  });

  it("cannot be removed, demoted or replaced, even by the table's owner", async () => {
    const other = await createUser();
    for (const statement of [
      sql`delete from platform_admins where user_id = ${founder.id}`,
      sql`update platform_admins set level = 'restricted', is_founder = false where user_id = ${founder.id}`,
      sql`update platform_admins set is_founder = false where user_id = ${founder.id}`,
      sql`update platform_admins set level = 'restricted' where user_id = ${founder.id}`,
      sql`delete from auth.users where id = ${founder.id}`,
    ]) {
      await expectDatabaseError(run(statement), /founder cannot be removed or demoted/);
    }
    await expectDatabaseError(
      run(sql`update platform_admins set user_id = ${other.id} where user_id = ${founder.id}`),
      /cannot move to another person/,
    );
    await expectDatabaseError(run(sql`truncate platform_admins`), /cannot be emptied/);
    const rows = await run(
      sql`select level, is_founder from platform_admins where user_id = ${founder.id}`,
    );
    expect([...rows]).toEqual([{ level: "super", is_founder: true }]);
  });

  it("is only one person, and always a super admin", async () => {
    const other = await createUser();
    await expectDatabaseError(
      run(
        sql`insert into platform_admins (user_id, level, is_founder) values (${other.id}, 'super', true)`,
      ),
      /platform_admins_one_founder/,
    );
    await expectDatabaseError(
      run(sql`insert into platform_admins (user_id, is_founder) values (${other.id}, true)`),
      /platform_admins_founder_is_super|platform_admins_one_founder/,
    );
  });
});

describe("the access log", () => {
  it("records every change made by hand, and nothing for a change that changes nothing", async () => {
    const staff = await createAdmin("restricted");
    await run(sql`update platform_admins set level = 'super' where user_id = ${staff.id}`);
    await run(sql`update platform_admins set level = 'super' where user_id = ${staff.id}`);
    await run(sql`delete from platform_admins where user_id = ${staff.id}`);
    const byHand = {
      is_founder: false,
      actor_user_id: null,
      database_role: "postgres",
      reason: null,
    };
    expect(await logOf(staff.id)).toEqual([
      { ...byHand, change: "added", old_level: null, new_level: "restricted" },
      { ...byHand, change: "changed", old_level: "restricted", new_level: "super" },
      { ...byHand, change: "removed", old_level: "super", new_level: null },
    ]);
  });

  it("records who did it and why when they are given, and shows them to a super admin", async () => {
    const boss = await createAdmin("super");
    const added = await createUser("New admin");
    await admin().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${boss.id}, true),
        set_config('app.admin_change_reason', ' Support team ', true)`);
      await tx.execute(sql`insert into platform_admins (user_id) values (${added.id})`);
    });
    const [row] = await withAdmin(boss, ({ tx }) =>
      tx.execute(sql`select * from app.admin_access_log(1, 0)`),
    );
    expect(row).toMatchObject({
      subject_name: "New admin",
      change: "added",
      new_level: "restricted",
      actor_name: "super admin",
      reason: "Support team",
    });
  });

  it("cannot be changed or emptied, even by the table's owner", async () => {
    await createAdmin("restricted");
    for (const statement of [
      sql`update admin_access_log set reason = 'Other'`,
      sql`delete from admin_access_log`,
      sql`truncate admin_access_log`,
    ]) {
      await expectDatabaseError(run(statement), /admin_access_log is append-only/);
    }
  });
});
