import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { demoKind, demoNoFiles } from "@/lib/demo";
import { takeEmailAllowance } from "@/lib/email-allowance";
import { NotFoundError, withBusiness, withGuest, withStore, withUser } from "@/lib/tenancy";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { readStorefrontSettings, visibleBanners } from "@/modules/accounts/settings";
import { listBusinesses, listDemoAccess } from "@/modules/admin/queries";
import { countEvents } from "@/modules/analytics/queries";
import { listStoreProducts } from "@/modules/catalog/store";
import { submitOrder } from "@/modules/orders/submit";
import { dailyOrderTotals, orderTotals } from "@/modules/orders/overview";
import { myTradeAccess, requestTradeAccess } from "@/modules/pricing/trade-access";
import { recordStorePage } from "@/modules/storefront/events";
import { viewStore } from "@/modules/storefront/viewing";
import {
  admin,
  asGuest,
  createBusiness,
  createUser,
  expectDatabaseError,
  makeAdmin,
} from "@/test/tenancy";
import { demoStatements, loadDemos } from "../../../scripts/demo/load.mjs";
import { countSql, demoParts } from "../../../scripts/demo/load-hosted.mjs";
import { demoAccessUntil, listDemos } from "./queries";

// Demo businesses (migration 0034, decision 0045): the prepared stores never change, each
// person sees and changes only their own copies, and nothing leaves a demo.

const session = vi.hoisted(() => ({
  current: null as { id: string; email: string; sessionId: string; twoStep: boolean } | null,
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => session.current,
  requireUser: async () => session.current,
  getAdminSession: async () => session.current,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));

const emailOf = (userId: string) => `${userId}@example.test`;
const asPerson = (userId: string | null) => {
  session.current = userId
    ? { id: userId, email: emailOf(userId), sessionId: "", twoStep: false }
    : null;
};
const one = async <T>(query: ReturnType<typeof sql>) =>
  Object.values((await admin().execute(query))[0] ?? {})[0] as T;

async function giveAccess(userId: string, interval = "7 days") {
  await admin().execute(sql`insert into demo_access (email, invited_by, expires_at)
    values (${emailOf(userId)}, ${userId}, now() + ${interval}::interval)`);
}
async function invited() {
  const { id } = await createUser("Participant");
  await giveAccess(id);
  return id;
}
const masterId = (slug: string) => one<string>(sql`select id from businesses where slug = ${slug}`);
const openDemo = (userId: string, master: string) =>
  withUser(userId, async ({ tx }) => {
    const [row] = await tx.execute<{ slug: string | null }>(
      sql`select app.open_demo(${master}) as slug`,
    );
    return row!.slug;
  });
async function openCopy(userId: string, master = sunrise) {
  const slug = (await openDemo(userId, master))!;
  const id = await masterId(slug);
  return { slug, id };
}
const nilaOf = async (userId: string) =>
  (await listMyBusinesses(userId)).find((item) => item.storeState === "none")!.id;

const tables = [
  "price_lists",
  "categories",
  "products",
  "product_variants",
  "prices",
  "trade_access",
  "orders",
  "order_items",
  "order_activity",
  "bills",
  "bill_items",
  "payments",
  "analytics_events",
];
/** A checksum of every row of a business, in every table a demo copies. */
async function fingerprint(businessId: string) {
  const marks = [
    await one(sql`select md5(b::text) from businesses b where id = ${businessId}`),
    ...(await Promise.all(
      tables.map((table) =>
        one(sql`select md5(coalesce(string_agg(t::text, '|' order by t::text), ''))
          from ${sql.identifier(table)} t where business_id = ${businessId}`),
      ),
    )),
  ];
  return marks.join();
}

/** Something in stock in the store that a buyer can order one minimum of. */
const pick = (businessId: string) =>
  admin()
    .execute<{ id: string; quantity: number; retail: string }>(
      sql`select v.id, greatest(p.min_order_qty, p.pack_size) as quantity,
            v.retail_price::text as retail
          from product_variants v join products p on p.id = v.product_id
          where v.business_id = ${businessId} and p.status = 'active' and (v.stock_qty is null or v.stock_qty >= 2 * greatest(p.min_order_qty, p.pack_size))
          order by p.name, v.id limit 1`,
    )
    .then((rows) => rows[0]!);

async function send(
  userId: string | null,
  storeSlug: string,
  storeId: string,
  buyerBusinessId: string | null = null,
  phone = "94100300199",
) {
  const line = await pick(storeId);
  return submitOrder({
    userId,
    buyerBusinessId,
    storeSlug,
    sessionId: randomUUID(),
    lines: [{ variantId: line.id, quantity: line.quantity }],
    details: { name: "Test", phone, shopName: "", method: "pickup", address: "", note: "" },
    expectedTotal: Number(line.retail) * line.quantity,
  });
}

const everything = {
  search: "",
  categorySlug: null,
  brand: null,
  minPrice: null,
  maxPrice: null,
  inStock: false,
  sort: "newest" as const,
  limit: 50,
  offset: 0,
};

// Making a copy moves thousands of rows, which can pass the usual 5 seconds on GitHub.
vi.setConfig({ testTimeout: 30_000 });

const loadedAt = Date.now() - 3 * 86_400_000;
let sunrise: string;
let kandy: string;
beforeAll(async () => {
  const owner = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
  await loadDemos(owner, loadedAt);
  await owner.end();
  sunrise = await masterId("demo-sunrise");
  kandy = await masterId("demo-kandy");
}, 60_000);
beforeEach(() => asPerson(null));

describe("loading in parts, as for a hosted project", () => {
  it("gives the same stores and orders as loading in one go", async () => {
    const owner = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
    const [before] = await owner.unsafe(countSql);
    const parts = demoParts(demoStatements(loadedAt));
    expect(Math.max(...parts.map((part) => Buffer.byteLength(part)))).toBeLessThan(750_000);
    for (const part of parts) await owner.unsafe(part, []);
    // Other test files add real businesses at the same time, so only the demos are compared.
    const demos = { ready: 1, stores: 6, demo_orders: before!.demo_orders };
    expect((await owner.unsafe(countSql))[0]).toMatchObject(demos);
    await owner.end();
  });
});

describe("who gets a demo", () => {
  it("is nobody without access, however they ask", async () => {
    const { id } = await createUser("Stranger");
    await expectDatabaseError(openDemo(id, sunrise), /no demo access/);
    expect(await demoAccessUntil(id)).toBeNull();
    expect(await listDemos(id)).toEqual([]);
    await expect(viewStore("demo-sunrise", async () => true)).rejects.toThrow(NotFoundError);
  });

  it("keeps the lists of people and demos out of reach of the app", async () => {
    for (const table of ["demo_access", "demo_templates"]) {
      const name = sql.identifier(table);
      await expectDatabaseError(
        asGuest((tx) => tx.execute(sql`select * from ${name}`)),
        /permission denied/,
      );
    }
    await expectDatabaseError(
      asGuest((tx) => tx.execute(sql`select app.delete_demo(${sunrise})`)),
      /permission denied/,
    );
  });

  it("lists the demos, and gives one person one copy of each", async () => {
    const person = await invited();
    const demos = await listDemos(person);
    expect(demos.map((demo) => demo.name)).toContain("Sunrise Distributors");
    expect(demos.every((demo) => demo.copy === null)).toBe(true);
    const first = await openDemo(person, sunrise);
    expect(demoKind(first!)).toBe("copy");
    expect(await openDemo(person, sunrise)).toBe(first);
    const mine = await listMyBusinesses(person);
    expect(mine).toHaveLength(2);
    expect(mine.every((item) => item.demo && item.role === "owner")).toBe(true);
    const later = await listDemos(person);
    expect(later.find((demo) => demo.id === sunrise)!.copy!.slug).toBe(first);
  });

  it("never copies a real business", async () => {
    const real = await createBusiness();
    const person = await invited();
    expect(await openDemo(person, real.businessId)).toBeNull();
  });
});

describe("one person's copy", () => {
  it("is closed to everyone else", async () => {
    const [a, b] = [await invited(), await invited()];
    const copy = await openCopy(a);
    await openCopy(b);
    await expect(withBusiness(copy.id, b, async () => true)).rejects.toThrow(NotFoundError);
    const seen = await withBusiness((await openCopy(b)).id, b, async ({ tx }) => {
      const [row] = await tx.execute<{ count: number }>(
        sql`select count(*)::int as count from orders where business_id = ${copy.id}`,
      );
      return row!.count;
    });
    expect(seen).toBe(0);
    for (const visitor of [b, null]) {
      asPerson(visitor);
      await expect(viewStore(copy.slug, async () => true)).rejects.toThrow(NotFoundError);
    }
    await expect(withStore(copy.slug, async () => true)).rejects.toThrow(NotFoundError);
    const restarted = await withUser(b, async ({ tx }) => {
      const [row] = await tx.execute<{ slug: string | null }>(
        sql`select app.restart_demo(${copy.slug}) as slug`,
      );
      return row!.slug;
    });
    expect(restarted).toBeNull();
    asPerson(a);
    expect(await viewStore(copy.slug, async (_, preview) => preview)).toBe(false);
  });

  it("takes orders and changes without touching the prepared store, a real shop or others", async () => {
    const [a, b] = [await invited(), await invited()];
    const real = await createBusiness();
    const other = await openCopy(b);
    const before = await Promise.all([sunrise, other.id, real.businessId].map(fingerprint));
    const copy = await openCopy(a);
    expect((await send(a, copy.slug, copy.id)).outcome).toBe("created");
    await withBusiness(copy.id, a, async ({ tx }) => {
      await tx.execute(sql`update products set name = 'Changed'`);
      await tx.execute(sql`update product_variants set retail_price = 1`);
      await tx.execute(sql`update businesses set name = 'My demo' where id = ${copy.id}`);
    });
    expect(await Promise.all([sunrise, other.id, real.businessId].map(fingerprint))).toEqual(
      before,
    );
    const fresh = await withUser(a, async ({ tx }) => {
      const [row] = await tx.execute<{ slug: string }>(
        sql`select app.restart_demo(${copy.slug}) as slug`,
      );
      return row!.slug;
    });
    expect(fresh).not.toBe(copy.slug);
    expect(await one(sql`select count(*)::int from businesses where id = ${copy.id}`)).toBe(0);
    expect(await one(sql`select name from businesses where slug = ${fresh}`)).toBe(
      "Sunrise Distributors",
    );
    expect(await fingerprint(sunrise)).toBe(before[0]);
  });

  it("lets its person ask for trade prices as the example shop, and decide as the seller", async () => {
    const person = await invited();
    const [first, second] = [await openCopy(person), await openCopy(person, kandy)];
    const nila = await nilaOf(person);
    expect((await myTradeAccess(person, first.slug, nila))?.status).toBe("approved");
    expect(await myTradeAccess(person, second.slug, nila)).toBeNull();
    expect(await requestTradeAccess(person, second.slug, nila, "Hello")).toBe("requested");
    const waiting = await withBusiness(second.id, person, async ({ tx }) => {
      const [row] = await tx.execute<{ status: string }>(
        sql`select status from trade_access where buyer_business_id = ${nila}`,
      );
      return row?.status;
    });
    expect(waiting).toBe("requested");
  });

  it("counts the person's own visits", async () => {
    const person = await invited();
    const copy = await openCopy(person);
    const visits = () =>
      one<number>(
        sql`select count(*)::int from analytics_events where business_id = ${copy.id} and kind = 'visit'`,
      );
    const before = await visits();
    await recordStorePage({ slug: copy.slug, userId: person, sessionId: null } as never);
    expect(await visits()).toBe(before + 1);
  });
});

describe("the edge between demo and real", () => {
  it("refuses orders and price requests across it", async () => {
    const person = await invited();
    const copy = await openCopy(person);
    const nila = await nilaOf(person);
    const real = await createBusiness();
    expect(await requestTradeAccess(person, real.slug, nila, null).catch(() => null)).toBeNull();
    await expectDatabaseError(
      admin().execute(sql`insert into trade_access (business_id, buyer_business_id, status)
        values (${copy.id}, ${real.businessId}, 'requested')`),
      /do not trade/,
    );
    expect((await send(person, "demo-sunrise", sunrise)).outcome).toBe("refused");
    expect((await send(null, copy.slug, copy.id)).outcome).toBe("refused");
  });

  it("keeps the number, address and state, and never a real phone number", async () => {
    const person = await invited();
    const copy = await openCopy(person);
    const change = (query: ReturnType<typeof sql>) =>
      withBusiness(copy.id, person, ({ tx }) => tx.execute(query));
    await expectDatabaseError(
      change(sql`update businesses set whatsapp = '+94771234567' where id = ${copy.id}`),
      /stays as it is|permission denied/,
    );
    await expectDatabaseError(
      admin().execute(sql`update businesses set demo = null where id = ${copy.id}`),
      /never becomes/,
    );
    await expectDatabaseError(send(person, copy.slug, copy.id, null, "94771234567"), /real phone/);
    const stranger = await createUser();
    await expectDatabaseError(
      admin().execute(sql`insert into memberships (business_id, user_id, role)
        values (${copy.id}, ${stranger.id}, 'staff')`),
      /no team/,
    );
  });

  it("emails nobody", async () => {
    const person = await invited();
    const copy = await openCopy(person);
    const placed = await send(person, copy.slug, copy.id);
    if (placed.outcome !== "created") throw new Error(placed.outcome);
    const found = await withGuest(({ tx }) =>
      tx.execute(sql`select * from app.new_order_email(${placed.token})`),
    );
    expect([...found]).toEqual([]);
    expect(await takeEmailAllowance(copy.slug, 1)).toBe(false);
  });

  it("opens an order for the demo's person alone, and only while the demo lives", async () => {
    const [person, stranger] = [await invited(), await invited()];
    const copy = await openCopy(person);
    const placed = await send(person, copy.slug, copy.id);
    if (placed.outcome !== "created") throw new Error(placed.outcome);
    const master = await one<string>(
      sql`select token from orders where business_id = ${sunrise} and source = 'guest' limit 1`,
    );
    const browser = "ab".repeat(32);
    const open = async (userId: string | null, token: string) => {
      const query = sql`select viewer, shown, way_in from app.open_order(${token}, ${browser})`;
      const rows = userId
        ? await withUser(userId, ({ tx }) => tx.execute(query))
        : await withGuest(({ tx }) => tx.execute(query));
      return { ...rows[0] };
    };
    const closed = { viewer: null, shown: false, way_in: null };
    expect(await open(person, placed.token!)).toMatchObject({ viewer: "buyer", shown: true });
    for (const token of [placed.token!, master]) {
      const [row] = await withGuest(({ tx }) =>
        tx.execute<{ result: string }>(
          sql`select app.check_order_number(${token}, '94100300199', ${browser}) as result`,
        ),
      );
      expect(row!.result).toBe("unknown");
      expect(await open(null, token)).toEqual(closed);
      expect(await open(stranger, token)).toEqual(closed);
    }
    await admin().execute(sql`update demo_access set created_at = now() - interval '2 days',
      expires_at = now() - interval '1 minute' where email = ${emailOf(person)}`);
    expect(await open(person, placed.token!)).toEqual(closed);
    const purchases = await withUser(person, ({ tx }) =>
      tx.execute(sql`select * from app.my_own_purchases(10, 0)`),
    );
    expect([...purchases]).toEqual([]);
  });

  it("keeps no file and fetches no picture", async () => {
    const person = await invited();
    const copy = await openCopy(person);
    asPerson(person);
    const fetched = vi.spyOn(globalThis, "fetch");
    const product = await one<string>(
      sql`select id from products where business_id = ${copy.id} limit 1`,
    );
    const { addPhotosFromLinksAction } = await import("@/modules/catalog/image-link-actions");
    const { uploadProductImageAction } = await import("@/modules/catalog/image-actions");
    const { uploadLogoAction } = await import("@/modules/accounts/actions");
    const form = new FormData();
    for (const name of ["image", "logo"]) form.append(name, new File(["x"], "a.png"));
    const refused = { ok: false, error: demoNoFiles };
    expect(
      await addPhotosFromLinksAction(copy.slug, [
        { productId: product, link: "https://example.test/a.png" },
      ]),
    ).toEqual(refused);
    expect(await uploadProductImageAction(copy.slug, product, form)).toEqual(refused);
    expect(await uploadLogoAction(copy.slug, form)).toEqual(refused);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("keeps demo addresses for demos", async () => {
    await expect(
      admin().execute(sql`insert into businesses (slug, name, business_type)
        values ('demo-mine', 'Mine', 'wholesaler')`),
    ).rejects.toThrow();
  });
});

describe("the end of access", () => {
  it("closes the copies at once, and ending it deletes them", async () => {
    const person = await invited();
    const copy = await openCopy(person);
    await admin().execute(sql`update demo_access set expires_at = now() - interval '1 minute',
      created_at = now() - interval '2 days' where email = ${emailOf(person)}`);
    expect(await listMyBusinesses(person)).toEqual([]);
    await expect(withBusiness(copy.id, person, async () => true)).rejects.toThrow(NotFoundError);
    asPerson(person);
    await expect(viewStore(copy.slug, async () => true)).rejects.toThrow(NotFoundError);

    const boss = await createUser("Super");
    session.current = { ...(await makeAdmin(boss.id)), email: emailOf(boss.id) };
    const { clearDemosAction } = await import("@/modules/admin/actions");
    const accessId = await one<string>(
      sql`select id from demo_access where email = ${emailOf(person)}`,
    );
    expect(await clearDemosAction({ accessId, end: true })).toEqual({ ok: true, changed: true });
    expect(await one(sql`select count(*)::int from businesses where demo_owner = ${person}`)).toBe(
      0,
    );
  });
});

describe("Super Admin", () => {
  it("gives access, and only a super admin can", async () => {
    const { giveDemoAccessAction, setDemoAction } = await import("@/modules/admin/actions");
    const person = await createUser();
    const input = { email: emailOf(person.id), days: "14" };
    asPerson(person.id);
    expect((await giveDemoAccessAction(input)).ok).toBe(false);
    const helper = await createUser("Restricted");
    session.current = { ...(await makeAdmin(helper.id, "restricted")), email: "" };
    expect((await giveDemoAccessAction(input)).ok).toBe(false);
    expect((await setDemoAction({ demoId: sunrise, available: true, isPublic: true })).ok).toBe(
      false,
    );
    expect(await demoAccessUntil(person.id)).toBeNull();
    const boss = await createUser("Super");
    session.current = { ...(await makeAdmin(boss.id)), email: "" };
    expect(await giveDemoAccessAction(input)).toMatchObject({ ok: true, changed: false });
    expect(await giveDemoAccessAction({ ...input, days: "30" })).toMatchObject({ changed: true });
    expect(await demoAccessUntil(person.id)).not.toBeNull();
    const seen = await listDemoAccess(session.current as never);
    expect(seen.people.find((row) => row.email === input.email)).toMatchObject({
      opens: 0,
      copies: 0,
      endedAt: null,
    });
    expect(seen.templates).toHaveLength(6);
    // It lets nobody set up a store or see admin pages.
    expect(
      await one(sql`select count(*)::int from seller_invitations where email = ${input.email}`),
    ).toBe(0);
  });

  it("does not see demos among real businesses", async () => {
    const boss = await createUser("Super");
    const { rows } = await listBusinesses(await makeAdmin(boss.id), {
      search: "Sunrise Distributors",
      page: 1,
    });
    expect(rows).toEqual([]);
  });

  it("can let everyone look at a prepared store, which still takes no orders", async () => {
    const look = () => withStore("demo-kandy", (context) => listStoreProducts(context, everything));
    await expect(look()).rejects.toThrow(NotFoundError);
    await admin().execute(
      sql`update demo_templates set is_public = true where business_id = ${kandy}`,
    );
    expect((await look()).total).toBeGreaterThan(5);
    const lists = await withStore("demo-kandy", async ({ tx }) => [
      ...(await tx.execute(sql`select id from orders where business_id = ${kandy}`)),
      ...(await tx.execute(sql`select p.variant_id from prices p join price_lists l
        on l.id = p.price_list_id where not l.is_retail`)),
    ]);
    expect(lists).toEqual([]);
    expect((await send(null, "demo-kandy", kandy)).outcome).toBe("refused");
    await admin().execute(
      sql`update demo_templates set is_public = false where business_id = ${kandy}`,
    );
  });
});

describe("what a demo holds", () => {
  it("adds up the same way in the reports as in its orders", async () => {
    const person = await invited();
    const copy = await openCopy(person);
    for (const days of [7, 30] as const) {
      const range = { days, timeZone: "Asia/Colombo" };
      const [totals, daily, visits] = await Promise.all([
        orderTotals(copy.id, person, range),
        dailyOrderTotals(copy.id, person, range),
        countEvents(copy.id, person, "visit", range),
      ]);
      const sum = [...daily.values()].reduce((all, day) => all + day.sales, 0);
      expect(totals.sales.current).toBeGreaterThan(0);
      expect(sum).toBe(totals.sales.current);
      expect(totals.orders.previous).toBeGreaterThan(0);
      expect(visits.current).toBeGreaterThan(totals.orders.current);
    }
    const wrong = await one(sql`select count(*)::int from orders o
      where o.business_id = ${copy.id} and (o.submitted_at > now() or o.subtotal <> (
        select sum(i.line_total) from order_items i where i.order_id = o.id))`);
    expect(wrong).toBe(0);
  });

  it("has banners and pictures the store page accepts", async () => {
    const rows = await admin().execute<{ id: string; settings: { storefront?: unknown } }>(
      sql`select id, settings from businesses where demo = 'master' and store_state <> 'none'`,
    );
    expect(rows).toHaveLength(6);
    for (const { id, settings } of rows) {
      const { banners } = readStorefrontSettings(settings.storefront);
      expect(visibleBanners(id, banners).length).toBeGreaterThan(0);
    }
  });
});
