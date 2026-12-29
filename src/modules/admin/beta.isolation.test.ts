import { randomInt, randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, NotFoundError, withAdmin, withUser } from "@/lib/tenancy";
import {
  admin,
  asGuest,
  asMember,
  createBusiness,
  createUser,
  expectDatabaseError,
  makeAdmin,
} from "@/test/tenancy";
import { countNewRegistrations, getBetaPage, listBetaRegistrations } from "./beta-queries";
import { betaPageDefaults, parseBetaListQuery } from "./beta-rules";

// Beta registrations (migration 0033, decision 0044): anyone may register, only platform
// admins may read, only super admins may change or export.

const session = vi.hoisted(() => ({
  current: null as { id: string; email: string; sessionId: string; twoStep: boolean } | null,
}));
vi.mock("@/lib/auth", () => ({ getAdminSession: async () => session.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
const turnstile = vi.hoisted(() => ({ outcome: "passed", calls: [] as unknown[] }));
vi.mock("@/lib/turnstile", () => ({
  maxTurnstileTokenLength: 2048,
  verifyTurnstile: async (...call: unknown[]) => {
    turnstile.calls.push(call);
    return turnstile.outcome;
  },
}));

const actions = () => import("./beta-actions");
const number = () => `+9477${randomInt(1_000_000, 9_999_999)}`;
const form = (change: Record<string, string> = {}) => {
  const data = new FormData();
  const fields = {
    person: "Nimal Perera",
    email: "nimal@example.com",
    name: "Example Traders",
    whatsapp: number(),
    city: "Kandy",
    wants: "sell",
    businessType: "",
    check: "token",
    ...change,
  };
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
const register = async (change?: Record<string, string>) =>
  (await actions()).registerForBetaAction(form(change));
const saved = async (whatsapp: string) =>
  (
    await admin().execute<{
      id: string;
      name: string;
      email: string | null;
      status: string;
      times_sent: number;
    }>(
      sql`select id, name, email, status, times_sent from beta_registrations where whatsapp = ${whatsapp}`,
    )
  )[0];
const query = (params = {}) => parseBetaListQuery(params);
const log = async (actor: string) => [
  ...(await admin().execute<{ action: string; detail: string }>(
    sql`select action, detail from beta_log where actor_user_id = ${actor} order by occurred_at`,
  )),
];

let staff: Awaited<ReturnType<typeof makeAdmin>>;
let looker: Awaited<ReturnType<typeof makeAdmin>>;

beforeEach(async () => {
  await admin().execute(sql`delete from beta_registrations`);
  await admin().execute(sql`delete from rate_limits where key = 'beta-registration'`);
  await admin().execute(
    sql`update beta_page set is_open = true, heading = null, intro = null, thanks = null`,
  );
  staff = await makeAdmin((await createUser("Super")).id);
  looker = await makeAdmin((await createUser("Restricted")).id, "restricted");
  session.current = null;
  turnstile.outcome = "passed";
  turnstile.calls = [];
});

describe("registering", () => {
  it("saves a visitor's details without making an account or an invitation", async () => {
    // A name of its own: other test files add people at the same time.
    const person = `Nimal ${randomUUID()}`;
    const whatsapp = number();
    expect(await register({ whatsapp, person, email: " Nimal@Example.com" })).toEqual({
      registered: true,
    });
    expect(await saved(whatsapp)).toMatchObject({
      name: person,
      email: "nimal@example.com",
      status: "new",
    });
    const [made] = await admin().execute(sql`
      select (select count(*)::int from auth.users u where u::text like ${`%${person}%`}) as accounts,
        (select count(*)::int from users u where u::text like ${`%${person}%`}) as people,
        (select count(*)::int from seller_invitations i where i::text like ${`%${person}%`}) as invitations`);
    expect(made).toEqual({ accounts: 0, people: 0, invitations: 0 });
    expect(turnstile.calls).toEqual([["token", { action: "beta" }]]);
  });

  it("answers a repeated number the same, and keeps the first details", async () => {
    const whatsapp = number();
    const first = await register({ whatsapp });
    expect(await register({ whatsapp, person: "Someone Else" })).toEqual(first);
    expect(await saved(whatsapp)).toMatchObject({ name: "Nimal Perera", times_sent: 2 });
  });

  it("keeps registrations without an email, and never adds one sent later", async () => {
    // As the version before 0035 sends it, while that version is still live.
    const whatsapp = number();
    const old = sql`select app.register_for_beta('Old', 'Old Shop', ${whatsapp}, 'Kandy', 'sell', null) as outcome`;
    expect([...(await asGuest((tx) => tx.execute(old)))]).toEqual([{ outcome: "registered" }]);
    // Anyone can type any number: their email must not land in someone else's registration.
    expect(await register({ whatsapp, email: "other@example.com" })).toEqual({ registered: true });
    expect(await saved(whatsapp)).toMatchObject({ name: "Old", email: null, times_sent: 2 });
    const { rows } = await listBetaRegistrations(staff, query());
    expect(rows).toMatchObject([{ name: "Old", email: null }]);
  });

  it("saves nothing for wrong details or without the check for people", async () => {
    const whatsapp = number();
    expect((await register({ whatsapp, person: "" })).errors).toEqual({
      person: "Enter your name.",
    });
    expect(turnstile.calls).toEqual([]);
    for (const outcome of ["failed", "missing", "unavailable"]) {
      turnstile.outcome = outcome;
      const answer = await register({ whatsapp });
      expect(answer.formError).toMatch(/security check/);
      expect(answer.values?.whatsapp).toBe(whatsapp);
    }
    expect(await saved(whatsapp)).toBeUndefined();
  });

  it("stops when registration is closed, and when too many arrive", async () => {
    const whatsapp = number();
    await admin().execute(sql`update beta_page set is_open = false`);
    expect((await register({ whatsapp })).formError).toMatch(/closed/);
    await admin().execute(sql`update beta_page set is_open = true`);
    await asGuest(async (tx) => {
      await tx.execute(
        sql`select app.hit_rate_limit('beta-registration', 1000, 3600) from generate_series(1, 1000)`,
      );
    });
    expect((await register({ whatsapp })).formError).toMatch(/Many people/);
    expect(await saved(whatsapp)).toBeUndefined();
  });

  it("refuses details the form would refuse, also straight in the database", async () => {
    await expectDatabaseError(
      asGuest((tx) =>
        tx.execute(sql`select app.register_for_beta('A', 'B', '077', 'Kandy', 'sell', null)`),
      ),
      /beta_registrations_whatsapp_check/,
    );
    for (const [email, problem] of [
      ["nimal", /beta_registrations_email_check/],
      [null, /email is required/],
    ] as const)
      await expectDatabaseError(
        asGuest((tx) =>
          tx.execute(
            sql`select app.register_for_beta('A', 'B', ${number()}, 'Kandy', 'sell', null, ${email})`,
          ),
        ),
        problem,
      );
  });
});

describe("who can reach registrations", () => {
  const reads: SQL[] = [
    sql`select * from app.admin_beta_registrations('', null, '', null, null, null, null, 25, 0)`,
    sql`select * from app.admin_beta_counts('', '', null, null, null, null)`,
    sql`select * from app.admin_beta_cities()`,
  ];
  const id = randomUUID();
  const changes: SQL[] = [
    sql`select * from app.admin_export_beta_registrations('', null, '', null, null, null, null)`,
    sql`select app.admin_set_beta_status(${id}, 'contacted')`,
    sql`select app.admin_remove_beta_registration(${id})`,
    sql`select app.admin_open_beta_page(false)`,
    sql`select app.admin_write_beta_page('x', 'x', 'x')`,
  ];

  it("refuses owners, people with no business and guests", async () => {
    const owner = await createBusiness();
    const nobody = await createUser();
    for (const call of [...reads, ...changes]) {
      for (const attempt of [
        () => asMember(owner, ({ tx }) => tx.execute(call)),
        () => withUser(nobody.id, ({ tx }) => tx.execute(call)),
        () => asGuest((tx) => tx.execute(call)),
      ]) {
        await expectDatabaseError(attempt(), /not a platform admin/);
      }
    }
  });

  it("lets a restricted admin look and change nothing", async () => {
    for (const call of reads) await withAdmin(looker, ({ tx }) => tx.execute(call));
    for (const call of changes) {
      await expectDatabaseError(
        withAdmin(looker, ({ tx }) => tx.execute(call)),
        /super admin required/,
      );
    }
    const whatsapp = number();
    await register({ whatsapp });
    const { id } = (await saved(whatsapp))!;
    session.current = looker;
    const refused = { ok: false, error: "Only a super admin can change registrations." };
    const act = await actions();
    expect(await act.setBetaStatusAction({ id, status: "invited" })).toEqual(refused);
    expect(await act.removeBetaRegistrationAction({ id })).toEqual(refused);
    expect(await act.exportBetaRegistrationsAction({})).toEqual(refused);
    expect(await act.openBetaPageAction(false)).toEqual(refused);
    expect(await act.saveBetaTextAction({ heading: "x", intro: "", thanks: "" })).toEqual(refused);
    session.current = { ...staff, twoStep: false };
    for (const change of [
      () => act.setBetaStatusAction({ id, status: "invited" }),
      () => act.removeBetaRegistrationAction({ id }),
      () => act.exportBetaRegistrationsAction({}),
      () => act.openBetaPageAction(false),
      () => act.saveBetaTextAction({ heading: "x", intro: "", thanks: "" }),
    ])
      expect(await change()).toMatchObject({ ok: false, needsCode: true });
    expect(await saved(whatsapp)).toMatchObject({ status: "new" });
    expect(await getBetaPage()).toEqual({ isOpen: true, ...betaPageDefaults });
  });

  it("keeps the tables and the internal function out of reach, even for a super admin", async () => {
    for (const statement of [
      sql`select 1 from beta_registrations`,
      sql`delete from beta_registrations`,
      sql`update beta_page set is_open = false`,
      sql`select 1 from beta_log`,
      sql`insert into beta_log (actor_user_id, action) values (${staff.id}, 'page')`,
    ]) {
      await expectDatabaseError(
        withAdmin(staff, ({ tx }) => tx.execute(statement)),
        /permission denied/,
      );
    }
    const open = await admin().execute<{ name: string; app: boolean }>(sql`
      select p.proname as name, has_function_privilege('dealer_app', p.oid, 'execute') as app
      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like '%beta%'
        and (p.proname = 'beta_registration_matches'
          or has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('service_role', p.oid, 'execute'))`);
    expect([...open]).toEqual([{ name: "beta_registration_matches", app: false }]);
  });

  it("needs two-step sign-in and a platform admin for every read", async () => {
    const stranger = { ...staff, id: (await createUser()).id };
    for (const read of [
      (who: typeof staff) => listBetaRegistrations(who, query()),
      (who: typeof staff) => countNewRegistrations(who),
    ]) {
      await expect(read({ ...staff, twoStep: false })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(read(stranger)).rejects.toBeInstanceOf(NotFoundError);
    }
  });
});

describe("the admin's list", () => {
  const names = async (params: Record<string, string>) =>
    (await listBetaRegistrations(staff, query(params))).rows.map((row) => row.name).sort();

  it("searches, filters and counts", async () => {
    await register({ person: "Asha", whatsapp: "077 123 4567", businessType: "importer" });
    await register({
      person: "Banu",
      email: "stores@example.com",
      name: "Banu Stores",
      city: "Jaffna",
      wants: "buy",
    });
    await register({ person: "Chen", city: "kandy", wants: "both" });
    await admin().execute(
      sql`update beta_registrations set created_at = '2026-12-01T18:30:00Z' where name = 'Banu'`,
    );
    expect(await names({})).toEqual(["Asha", "Banu", "Chen"]);
    expect(await names({ q: "077 1234" })).toEqual(["Asha"]);
    expect(await names({ q: "banu st" })).toEqual(["Banu"]);
    expect(await names({ q: "Stores@Example" })).toEqual(["Banu"]);
    expect(await names({ q: "%" })).toEqual([]);
    expect(await names({ city: "Kandy" })).toEqual(["Asha", "Chen"]);
    expect(await names({ type: "importer" })).toEqual(["Asha"]);
    expect(await names({ wants: "sell" })).toEqual(["Asha", "Chen"]);
    // Midnight in Sri Lanka: already the 2nd there.
    expect(await names({ from: "2026-12-02", to: "2026-12-02" })).toEqual(["Banu"]);
    expect(await names({ to: "2026-12-01" })).toEqual([]);

    const list = await listBetaRegistrations(staff, query({ wants: "buy", status: "contacted" }));
    expect(list.rows).toEqual([]);
    expect(list.counts).toMatchObject({ all: 2, new: 2, contacted: 0 });
    expect(list.cities).toEqual(["Jaffna", "Kandy"]);
    expect(await countNewRegistrations(staff)).toBe(3);
  });

  it("changes a status, exports, deletes, and logs each without personal details", async () => {
    const whatsapp = number();
    await register({ whatsapp, name: "=1+1" });
    const { id } = (await saved(whatsapp))!;
    session.current = staff;
    const act = await actions();
    expect(await act.setBetaStatusAction({ id, status: "contacted" })).toEqual({
      ok: true,
      changed: true,
    });
    expect(await act.setBetaStatusAction({ id, status: "contacted" })).toEqual({
      ok: true,
      changed: false,
    });
    expect((await act.setBetaStatusAction({ id: randomUUID(), status: "new" })).ok).toBe(false);
    expect((await act.setBetaStatusAction({ id, status: "vip" })).ok).toBe(false);
    expect(await act.exportBetaRegistrationsAction({ status: "contacted" })).toMatchObject({
      ok: true,
      rows: [
        [
          expect.any(String),
          "Contacted",
          "Nimal Perera",
          "=1+1",
          whatsapp,
          "nimal@example.com",
          "Kandy",
          "Sell",
          "",
        ],
      ],
    });
    expect(await act.removeBetaRegistrationAction({ id })).toEqual({ ok: true, changed: true });
    expect(await act.removeBetaRegistrationAction({ id })).toEqual({ ok: true, changed: false });
    expect(await saved(whatsapp)).toBeUndefined();
    expect(await log(staff.id)).toEqual([
      { action: "status", detail: "new to contacted" },
      { action: "exported", detail: "1" },
      { action: "removed", detail: "" },
    ]);
    await expectDatabaseError(admin().execute(sql`delete from beta_log`), /append-only/);
  });

  it("opens and closes the page and changes its words", async () => {
    session.current = staff;
    const act = await actions();
    expect((await act.openBetaPageAction(false)).ok).toBe(true);
    const text = { heading: "Join us", intro: "", thanks: betaPageDefaults.thanks };
    expect(await act.saveBetaTextAction(text)).toEqual({ ok: true });
    expect(await getBetaPage()).toEqual({
      ...betaPageDefaults,
      isOpen: false,
      heading: "Join us",
    });
    expect((await log(staff.id)).map(({ detail }) => detail)).toEqual([
      "closed",
      expect.stringMatching(/^text \| Join us/),
    ]);
    expect(await act.saveBetaTextAction({ ...text, heading: "a".repeat(81) })).toMatchObject({
      ok: false,
      field: "heading",
    });
  });
});
