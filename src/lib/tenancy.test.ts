import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError, withBusiness } from "@/lib/tenancy";
import { addMember, admin, asMember, createBusiness, createUser } from "@/test/tenancy";

describe("withBusiness", () => {
  it("runs with the member's role and the business set", async () => {
    const a = await createBusiness();
    const result = await asMember(a, async ({ tx, role }) => {
      const [row] = await tx.execute<{ business_id: string }>(
        sql`select app.current_business_id() as business_id`,
      );
      return { role, businessId: row?.business_id };
    });
    expect(result).toEqual({ role: "owner", businessId: a.businessId });
  });

  it("refuses a user who is not a member, with not found", async () => {
    const a = await createBusiness();
    const outsider = await createUser();
    await expect(withBusiness(a.businessId, outsider.id, async () => "ran")).rejects.toThrow(
      NotFoundError,
    );
  });

  it("refuses a member of another business, with not found", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    await expect(withBusiness(b.businessId, a.userId, async () => "ran")).rejects.toThrow(
      NotFoundError,
    );
  });

  it("refuses malformed ids without querying", async () => {
    await expect(withBusiness("1 or 1=1", "x", async () => "ran")).rejects.toThrow(NotFoundError);
  });

  it("refuses staff when the owner role is required", async () => {
    const a = await createBusiness();
    const staffId = await addMember(a.businessId, "staff");
    await expect(
      withBusiness(a.businessId, staffId, async () => "ran", { requireRole: "owner" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(withBusiness(a.businessId, staffId, async () => "ran")).resolves.toBe("ran");
  });

  it("clears the business setting when the transaction ends", async () => {
    const a = await createBusiness();
    await asMember(a, async () => undefined);
    const [row] = await admin().execute<{ value: string | null }>(
      sql`select current_setting('app.business_id', true) as value`,
    );
    expect(row?.value ?? "").toBe("");
  });
});

describe("dealer_app role", () => {
  it("cannot bypass row-level security", async () => {
    const [row] = await admin().execute<{ rolbypassrls: boolean; rolsuper: boolean }>(
      sql`select rolbypassrls, rolsuper from pg_roles where rolname = 'dealer_app'`,
    );
    expect(row).toEqual({ rolbypassrls: false, rolsuper: false });
  });

  it("app.current_business_id() runs as a role that bypasses row-level security", async () => {
    const [row] = await admin().execute<{ bypasses: boolean; definer: boolean }>(sql`
      select (r.rolsuper or r.rolbypassrls) as bypasses, p.prosecdef as definer
      from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.oid = 'app.current_business_id()'::regprocedure`);
    expect(row).toEqual({ bypasses: true, definer: true });
  });

  it("owns no tables, so policies always apply", async () => {
    const rows = await admin().execute(
      sql`select tablename from pg_tables where tableowner = 'dealer_app'`,
    );
    expect(rows).toHaveLength(0);
  });

  it("has row-level security forced on every table in public", async () => {
    const rows = await admin().execute<{ relname: string }>(sql`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and not (c.relrowsecurity and c.relforcerowsecurity)`);
    expect(rows.map((r) => r.relname)).toEqual([]);
  });
});

describe("Supabase data API roles", () => {
  it("anon and authenticated have no access to any table", async () => {
    const rows = await admin().execute<{ role: string; tablename: string }>(sql`
      select r.rolname as role, t.schemaname || '.' || t.tablename as tablename
      from pg_tables t cross join pg_roles r
      where t.schemaname in ('public', 'app', 'migrations')
        and r.rolname in ('anon', 'authenticated')
        and (has_table_privilege(r.oid, format('%I.%I', t.schemaname, t.tablename), 'select')
          or has_table_privilege(r.oid, format('%I.%I', t.schemaname, t.tablename), 'insert')
          or has_table_privilege(r.oid, format('%I.%I', t.schemaname, t.tablename), 'update')
          or has_table_privilege(r.oid, format('%I.%I', t.schemaname, t.tablename), 'delete'))`);
    expect(rows).toEqual([]);
  });

  it("the app cannot read the migrations log", async () => {
    const [row] = await admin().execute<{ allowed: boolean }>(
      sql`select has_schema_privilege('dealer_app', 'migrations', 'usage') as allowed`,
    );
    expect(row?.allowed).toBe(false);
  });
});
