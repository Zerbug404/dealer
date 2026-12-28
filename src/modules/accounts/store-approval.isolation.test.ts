import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { isReservedSlug } from "@/lib/reserved-slugs";
import { withAdmin, withUser } from "@/lib/tenancy";
import {
  addMember,
  admin,
  asGuest,
  asMember,
  createBusiness,
  createUser,
  expectDatabaseError,
  inviteSeller,
  makeAdmin,
} from "@/test/tenancy";
import type { StoreState } from "./schema";

// Store approval, seller invitations and buying-only businesses (migration 0030, decision 0032).

const newSlug = () => `sa-${randomUUID().slice(0, 8)}`;
const asUser = (userId: string, statement: SQL) =>
  withUser(userId, async ({ tx }) => [...(await tx.execute<Record<string, unknown>>(statement))]);
const asOwner = (business: { businessId: string; userId: string }, statement: SQL) =>
  asMember(business, async ({ tx }) => [...(await tx.execute<Record<string, unknown>>(statement))]);
const setUpStore = (slug: string) =>
  sql`select app.create_business(${slug}, 'Shop', 'other', 'Kandy', '+94771234567') as id`;

async function buyingBusiness() {
  const user = await createUser();
  const [row] = await asUser(
    user.id,
    sql`select * from app.create_buying_business('Kandy Shop', 'Kandy', '+94771234567')`,
  );
  return { businessId: row!.id as string, slug: row!.slug as string, userId: user.id };
}

async function stateOf(businessId: string) {
  const [row] = await admin().execute<{ state: StoreState; message: string | null; slug: string }>(
    sql`select store_state as state, store_message as message, slug from businesses
        where id = ${businessId}`,
  );
  return row!;
}

async function addProduct(businessId: string, status = "active") {
  const [row] = await admin().execute<{ id: string }>(
    sql`insert into products (business_id, name, status) values (${businessId}, 'Kettle', ${status})
        returning id`,
  );
  await admin().execute(
    sql`insert into product_variants (business_id, product_id, sku, retail_price)
        values (${businessId}, ${row!.id}, 'K-1', 10000)`,
  );
  return row!.id;
}

let boss: Awaited<ReturnType<typeof makeAdmin>>;
const asBoss = async (statement: SQL, who = boss) =>
  withAdmin(who, async ({ tx }) => [...(await tx.execute<Record<string, unknown>>(statement))]);

beforeEach(async () => {
  boss = await makeAdmin((await createUser("Super admin")).id);
});

describe("seller invitations", () => {
  it("let one invited person set up one store, which starts closed", async () => {
    const user = await createUser();
    const may = sql`select app.may_set_up_store() as may`;
    expect(await asUser(user.id, may)).toEqual([{ may: false }]);
    await expectDatabaseError(asUser(user.id, setUpStore(newSlug())), /not_invited/);
    await inviteSeller(user.id);
    expect(await asUser(user.id, may)).toEqual([{ may: true }]);
    const [made] = await asUser(user.id, setUpStore(newSlug()));
    expect((await stateOf(made!.id as string)).state).toBe("closed");
    await expectDatabaseError(asUser(user.id, setUpStore(newSlug())), /not_invited/);
  });

  it("are spent once when two requests arrive together", async () => {
    const user = await createUser();
    await inviteSeller(user.id);
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => asUser(user.id, setUpStore(newSlug()))),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  });

  it("stay unused when the store could not be made", async () => {
    const user = await createUser();
    await inviteSeller(user.id);
    const taken = await createBusiness();
    await expectDatabaseError(asUser(user.id, setUpStore(taken.slug)), /businesses_slug_key/);
    await asUser(user.id, setUpStore(newSlug()));
  });

  it("follow the Google account, not an email changed in Supabase", async () => {
    const invited = await createUser();
    await inviteSeller(invited.id);
    const other = await createUser();
    await admin().execute(sql`delete from auth.identities where user_id = ${invited.id}`);
    await admin().execute(
      sql`update auth.users set email = 'moved-' || email where id = ${invited.id}`,
    );
    await admin().execute(
      sql`update auth.users set email = ${`${invited.id}@example.test`} where id = ${other.id}`,
    );
    await expectDatabaseError(asUser(other.id, setUpStore(newSlug())), /not_invited/);
    // Nor another provider, nor an address Google has not verified.
    const identity = (provider: string, verified?: boolean) =>
      admin().execute(sql`insert into auth.identities (user_id, provider, identity_data)
        values (${other.id}, ${provider}, ${JSON.stringify({
          email: `${invited.id}@example.test`,
          email_verified: verified,
        })}::jsonb)`);
    await identity("email", true);
    await identity("google", false);
    await identity("google");
    await expectDatabaseError(asUser(other.id, setUpStore(newSlug())), /not_invited/);
    await identity("google", true);
    await asUser(other.id, setUpStore(newSlug()));
  });

  it("are managed by super admins only", async () => {
    const seller = await createUser();
    const email = `${seller.id}@example.test`;
    const invite = (text: string) => sql`select app.admin_invite_seller(${text}) as outcome`;
    expect(await asBoss(invite(` ${email.toUpperCase()} `))).toEqual([{ outcome: "invited" }]);
    expect(await asBoss(invite(email))).toEqual([{ outcome: "already" }]);
    expect(await asBoss(invite("not an email"))).toEqual([{ outcome: "invalid" }]);
    expect(await asBoss(sql`select app.admin_invite_seller(null) as outcome`)).toEqual([
      { outcome: "invalid" },
    ]);
    const list = sql`select id, email, used_at from app.admin_seller_invitations(100, 0)`;
    const mine = (await asBoss(list)).find((row) => row.email === email)!;
    expect(mine.used_at).toBeNull();

    const helper = await makeAdmin((await createUser("Helper")).id, "restricted");
    const withdraw = sql`select app.admin_withdraw_invitation(${mine.id}) as done`;
    await expectDatabaseError(asBoss(withdraw, helper), /super admin required/);
    await expectDatabaseError(asBoss(invite("x@example.test"), helper), /super admin required/);
    expect(await asBoss(withdraw)).toEqual([{ done: true }]);
    expect(await asBoss(withdraw)).toEqual([{ done: false }]);
    await expectDatabaseError(asUser(seller.id, setUpStore(newSlug())), /not_invited/);
  });

  it("cannot be read or written by the app", async () => {
    const a = await createBusiness();
    for (const statement of [
      sql`select 1 from seller_invitations`,
      sql`insert into seller_invitations (email, invited_by) values ('a@b.test', ${a.userId})`,
      sql`select app.use_seller_invitation(${a.businessId})`,
      sql`select app.my_google_emails()`,
      sql`select app.add_business('x-y-z', 'X', 'other', 'Kandy', '+94771234567', 'open')`,
      sql`update businesses set store_state = 'open'`,
    ]) {
      await expectDatabaseError(asOwner(a, statement), /permission denied/);
    }
  });
});

describe("a business that only buys", () => {
  it("needs no invitation or store address, and has no store", async () => {
    const buyer = await buyingBusiness();
    expect(isReservedSlug(buyer.slug)).toBe(true);
    expect(buyer.slug).toHaveLength("buyer-".length + 16);
    expect((await stateOf(buyer.businessId)).state).toBe("none");
    const found = await asGuest((tx) =>
      tx.execute(sql`select app.store_id_for_slug(${buyer.slug}) as id`),
    );
    expect([...found]).toEqual([{ id: null }]);
    expect(
      await asUser(buyer.userId, sql`select app.preview_store_id(${buyer.slug}) as id`),
    ).toEqual([{ id: null }]);
  });

  it("can ask an open store for trade prices", async () => {
    const buyer = await buyingBusiness();
    const seller = await createBusiness();
    const rows = await asUser(
      buyer.userId,
      sql`select app.request_trade_access(${seller.slug}, ${buyer.businessId}, null) as status`,
    );
    expect(rows).toEqual([{ status: "requested" }]);
    expect(await asOwner(seller, sql`select name, whatsapp from app.trade_buyers()`)).toEqual([
      { name: "Kandy Shop", whatsapp: "+94771234567" },
    ]);
    await admin().execute(
      sql`update trade_access set status = 'declined' where business_id = ${seller.businessId}`,
    );
    expect(await asOwner(seller, sql`select name, whatsapp from app.trade_buyers()`)).toEqual([
      { name: "Kandy Shop", whatsapp: "" },
    ]);
  });

  it("cannot make a catalogue, imports or price lists", async () => {
    const buyer = await buyingBusiness();
    const id = buyer.businessId;
    for (const statement of [
      sql`insert into categories (business_id, name, slug) values (${id}, 'Cups', 'cups')`,
      sql`insert into products (business_id, name) values (${id}, 'Cup')`,
      sql`insert into import_jobs (business_id, created_by, file_name) values (${id}, ${buyer.userId}, 'a.csv')`,
      sql`insert into price_lists (business_id, name, label) values (${id}, 'Trade', 'Trade')`,
    ]) {
      await expectDatabaseError(asOwner(buyer, statement), /row-level security|permission denied/);
    }
  });

  it("cannot upload any file, and a seller with a closed store can", async () => {
    const buyer = await buyingBusiness();
    // A product written behind the app's back must not open the folder either.
    const product = await addProduct(buyer.businessId);
    const seller = await createBusiness({ storeState: "closed" });
    const upload = (
      business: { businessId: string; userId: string },
      bucket: string,
      path: string,
    ) =>
      admin().transaction(async (tx) => {
        await tx.execute(sql`select set_config('request.jwt.claim.sub', ${business.userId}, true)`);
        await tx.execute(sql`set local role authenticated`);
        await tx.execute(
          sql`insert into storage.objects (bucket_id, name) values (${bucket}, ${path})`,
        );
      });
    const files = (id: string): [string, string][] => [
      ["logos", `${id}/${randomUUID()}.png`],
      ["store-banners", `${id}/${randomUUID()}.webp`],
      ["product-images", `${id}/categories/${randomUUID()}.webp`],
    ];
    for (const [bucket, path] of [
      ...files(buyer.businessId),
      ["product-images", `${buyer.businessId}/${product}/${randomUUID()}.webp`] as const,
    ]) {
      await expectDatabaseError(upload(buyer, bucket, path), /row-level security/);
    }
    for (const [bucket, path] of files(seller.businessId)) await upload(seller, bucket, path);
  });

  it("starts selling with an invitation, by its owner, and keeps its records", async () => {
    const buyer = await buyingBusiness();
    const slug = newSlug();
    const start = (address: string) => sql`select app.start_selling(${address}, 'importer')`;
    await expectDatabaseError(asOwner(buyer, start(slug)), /not_invited/);
    await inviteSeller(buyer.userId);
    await expectDatabaseError(asOwner(buyer, start("admin")), /slug_reserved/);
    await expectDatabaseError(asOwner(buyer, start(`buyer-${"a".repeat(16)}`)), /slug_reserved/);
    const staff = await addMember(buyer.businessId, "staff");
    await inviteSeller(staff);
    await expectDatabaseError(
      asOwner({ businessId: buyer.businessId, userId: staff }, start(slug)),
      /not an owner/,
    );
    await asOwner(buyer, start(slug));
    expect(await stateOf(buyer.businessId)).toMatchObject({ state: "closed", slug });
    await inviteSeller(buyer.userId);
    await expectDatabaseError(asOwner(buyer, start(newSlug())), /already sells/);
  });
});

describe("opening a store", () => {
  const ask = sql`select app.request_store_opening() as outcome`;
  const decide = (id: string, decision: string, note: string | null = null) =>
    sql`select app.admin_decide_store(${id}, ${decision}, ${note}) as outcome`;

  async function readyToAsk() {
    const a = await createBusiness({ storeState: "closed" });
    await admin().execute(
      sql`update businesses set whatsapp = '+94771234567' where id = ${a.businessId}`,
    );
    await addProduct(a.businessId);
    return a;
  }

  it("needs a number, a visible product and an owner", async () => {
    const a = await createBusiness({ storeState: "closed" });
    expect(await asOwner(a, ask)).toEqual([{ outcome: "whatsapp" }]);
    await admin().execute(
      sql`update businesses set whatsapp = '+94771234567' where id = ${a.businessId}`,
    );
    await addProduct(a.businessId, "hidden");
    expect(await asOwner(a, ask)).toEqual([{ outcome: "products" }]);
    await admin().execute(
      sql`update products set status = 'active' where business_id = ${a.businessId}`,
    );
    const staff = await addMember(a.businessId, "staff");
    expect(await asOwner({ ...a, userId: staff }, ask)).toEqual([{ outcome: null }]);
    expect(await asOwner(a, ask)).toEqual([{ outcome: "requested" }]);
    expect(await asOwner(a, ask)).toEqual([{ outcome: "unchanged" }]);
    expect(await asOwner(await buyingBusiness(), ask)).toEqual([{ outcome: null }]);
  });

  it("is decided by a super admin, with a reason and an audit entry", async () => {
    const a = await readyToAsk();
    expect(await asBoss(decide(a.businessId, "open"))).toEqual([{ outcome: "unchanged" }]);
    await asOwner(a, ask);
    const waiting = sql`select id from app.admin_businesses(${a.slug}, 'waiting', 25, 0)`;
    expect(await asBoss(waiting)).toEqual([{ id: a.businessId }]);
    await expectDatabaseError(asBoss(decide(a.businessId, "declined", " ")), /message is needed/);
    const helper = await makeAdmin((await createUser("Helper")).id, "restricted");
    await expectDatabaseError(asBoss(decide(a.businessId, "open"), helper), /super admin required/);

    expect(await asBoss(decide(a.businessId, "declined", "Add prices"))).toEqual([
      { outcome: "changed" },
    ]);
    expect(await stateOf(a.businessId)).toMatchObject({ state: "declined", message: "Add prices" });
    await asOwner(a, ask);
    expect(await stateOf(a.businessId)).toMatchObject({ state: "waiting", message: null });
    await asBoss(decide(a.businessId, "open"));
    expect((await stateOf(a.businessId)).state).toBe("open");
    await asBoss(decide(a.businessId, "closed", "Owner asked"));
    expect((await stateOf(a.businessId)).state).toBe("closed");
    expect(await asBoss(decide(randomUUID(), "open"))).toEqual([{ outcome: "missing" }]);
    expect(await asBoss(waiting)).toEqual([]);

    const audit = await admin().execute<{ action: string }>(
      sql`select action from audit_log where business_id = ${a.businessId} order by occurred_at`,
    );
    expect(audit.map((row) => row.action)).toEqual([
      "store_declined",
      "store_opened",
      "store_closed",
    ]);
  });

  it("can be asked three times a day", async () => {
    const a = await readyToAsk();
    for (let time = 0; time < 3; time += 1) {
      expect(await asOwner(a, ask)).toEqual([{ outcome: "requested" }]);
      await asBoss(decide(a.businessId, "declined", "No"));
    }
    expect(await asOwner(a, ask)).toEqual([{ outcome: "limited" }]);
  });
});

describe("a store that is not open", () => {
  const states = ["closed", "waiting", "declined"] as const;
  const count = sql`select count(*)::int as n from products`;

  /** What someone sees in the store, with the settings the preview pages will use. */
  const preview = (slug: string, userId: string, sessionId = "") =>
    asGuest(async (tx) => {
      await tx.execute(sql`select set_config('app.preview_user_id', ${userId}, true)`);
      await tx.execute(sql`select set_config('app.session_id', ${sessionId}, true)`);
      const [found] = await tx.execute<{ id: string | null }>(
        sql`select app.preview_store_id(${slug}) as id`,
      );
      await tx.execute(sql`select set_config('app.store_id', ${found?.id ?? ""}, true)`);
      const [products] = await tx.execute<{ n: number }>(count);
      return { found: found!.id !== null, products: products!.n };
    });

  it("shows, sells and counts nothing, whatever its address or id is used for", async () => {
    for (const storeState of states) {
      const store = await createBusiness({ storeState });
      await addProduct(store.businessId);
      const buyer = await createBusiness();
      const [variant] = await admin().execute<{ id: string }>(
        sql`select id from product_variants where business_id = ${store.businessId}`,
      );
      const guest = await asGuest(async (tx) => {
        // Even a caller that already knows the store's id.
        await tx.execute(sql`select set_config('app.store_id', ${store.businessId}, true)`);
        const [products] = await tx.execute<{ n: number }>(count);
        const profile = await tx.execute(sql`select * from app.store_profile()`);
        const [event] = await tx.execute<{ saved: boolean }>(
          sql`select app.record_store_event(${randomUUID()}, 'visit', null) as saved`,
        );
        return { products: products!.n, profile: profile.length, event: event!.saved };
      });
      expect(guest).toEqual({ products: 0, profile: 0, event: false });
      const lines = JSON.stringify([{ variantId: variant!.id, quantity: 1 }]);
      const details = JSON.stringify({ name: "Nimal", phone: "94771234567", method: "pickup" });
      const [order] = await asGuest((tx) =>
        tx.execute<{ outcome: string }>(sql`select outcome from app.submit_order(
          ${store.slug}, null, ${randomUUID()}, ${lines}::jsonb, ${details}::jsonb, 10000)`),
      );
      expect(order!.outcome).toBe("refused");
      expect(
        await asUser(
          buyer.userId,
          sql`select app.request_trade_access(${store.slug}, ${buyer.businessId}, null) as status`,
        ),
      ).toEqual([{ status: null }]);
    }
  });

  it("is previewed by its own team only, and by an admin while it waits", async () => {
    const other = await createBusiness();
    const hidden = { found: false, products: 0 };
    for (const storeState of states) {
      const store = await createBusiness({ storeState });
      await addProduct(store.businessId);
      const staff = await addMember(store.businessId, "staff");
      expect(await preview(store.slug, store.userId)).toEqual({ found: true, products: 1 });
      expect(await preview(store.slug, staff)).toEqual({ found: true, products: 1 });
      expect(await preview(store.slug, other.userId)).toEqual(hidden);
      expect(await preview(store.slug, "")).toEqual(hidden);
      expect(await preview(store.slug, boss.id, boss.sessionId)).toEqual(
        storeState === "waiting" ? { found: true, products: 1 } : hidden,
      );
      // An admin without the two-step session is like anyone else.
      expect(await preview(store.slug, boss.id)).toEqual(hidden);
      expect(await preview(store.slug, other.userId, boss.sessionId)).toEqual(hidden);
    }
  });

  it("is hidden from an admin whose account has a second authenticator", async () => {
    const store = await createBusiness({ storeState: "waiting" });
    await admin().execute(
      sql`insert into auth.mfa_factors (user_id, status) values (${boss.id}, 'verified')`,
    );
    expect((await preview(store.slug, boss.id, boss.sessionId)).found).toBe(false);
  });

  it("counts no visit in a preview", async () => {
    const store = await createBusiness({ storeState: "closed" });
    await asGuest(async (tx) => {
      await tx.execute(sql`select set_config('app.preview_user_id', ${store.userId}, true)`);
      await tx.execute(sql`select set_config('app.store_id', ${store.businessId}, true)`);
      await tx.execute(sql`select app.record_store_event(${randomUUID()}, 'visit', null)`);
    });
    const [events] = await admin().execute<{ n: number }>(
      sql`select count(*)::int as n from analytics_events where business_id = ${store.businessId}`,
    );
    expect(events!.n).toBe(0);
  });

  it("closes for buyers at once when a super admin closes it", async () => {
    const store = await createBusiness();
    const find = () =>
      asGuest(async (tx) => {
        const [row] = await tx.execute<{ id: string | null }>(
          sql`select app.store_id_for_slug(${store.slug}) as id`,
        );
        return row!.id;
      });
    expect(await find()).toBe(store.businessId);
    await asBoss(sql`select app.admin_decide_store(${store.businessId}, 'closed', 'Pause')`);
    expect(await find()).toBeNull();
  });
});
