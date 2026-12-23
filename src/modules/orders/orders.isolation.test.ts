import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { takePercentOff } from "@/lib/money";
import { resolvePrices } from "@/modules/pricing/rules";
import type { Transaction } from "@/lib/db";
import { withBusiness, withGuest, withStore, withUser } from "@/lib/tenancy";
import { priceLists } from "@/modules/pricing/schema";
import { addMember, admin, createBusiness, createUser, expectDatabaseError } from "@/test/tenancy";

// Orders (migration 0017, docs/specs/M4-orders.md): only app.submit_order creates
// them, pricing every line in the database; the seller's members work them; buyers
// read them only by link token or as members of the buying business; no business
// sees another's orders (docs/rules/tenancy.md, rule 6).

type Variant = { productId: string; variantId: string };

async function product(
  businessId: string,
  name: string,
  retail: number,
  extra: { status?: string; stock?: number | null; min?: number; pack?: number } = {},
): Promise<Variant> {
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(sql`insert into products
      (id, business_id, name, status, min_order_qty, pack_size, option_names)
    values (${productId}, ${businessId}, ${name}, ${extra.status ?? "active"}, ${extra.min ?? 1},
      ${extra.pack ?? 1}, ${sql`'{Size}'::text[]`})`);
  await admin().execute(sql`insert into product_variants
      (id, business_id, product_id, sku, retail_price, stock_qty, options)
    values (${variantId}, ${businessId}, ${productId}, ${`${name}-${variantId.slice(0, 6)}`},
      ${retail}, ${extra.stock ?? null}, ${JSON.stringify({ Size: "L" })}::jsonb)`);
  return { productId, variantId };
}

/** A store with Retail, Reseller (entered prices) and Wholesale (20 % off), and products. */
async function store(name = "Lanka Lighting", checkout: Record<string, unknown> = {}) {
  const seller = await createBusiness({ name });
  await admin().execute(sql`update businesses
    set settings = jsonb_build_object('checkout', ${JSON.stringify(checkout)}::jsonb)
    where id = ${seller.businessId}`);
  const lists = await admin()
    .insert(priceLists)
    .values([
      { businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true },
      { businessId: seller.businessId, name: "Reseller", label: "Reseller price" },
      {
        businessId: seller.businessId,
        name: "Wholesale",
        label: "Wholesale price",
        percentOffBp: 2000,
      },
    ])
    .returning();
  const lamp = await product(seller.businessId, "Lamp", 1_000_00);
  const bulb = await product(seller.businessId, "Bulb", 333, { min: 12, pack: 6 });
  return { ...seller, resellerId: lists[1]!.id, wholesaleId: lists[2]!.id, lamp, bulb };
}

type Store = Awaited<ReturnType<typeof store>>;

async function approvedBuyer(at: Store, listId: string) {
  const business = await createBusiness({ name: "Galle Electric" });
  await admin().execute(sql`insert into trade_access
      (business_id, buyer_business_id, status, price_list_id, decided_at)
    values (${at.businessId}, ${business.businessId}, 'approved', ${listId}, now())`);
  return business;
}

const details = {
  name: "Nimal Perera",
  phone: "94771234567",
  shopName: "Nimal Stores",
  method: "pickup",
  address: "",
  note: "",
};

type Submit = {
  slug: string;
  buyerId?: string | null;
  lines: { variantId: string; quantity: number }[];
  expected: number;
  details?: Record<string, unknown>;
  session?: string;
};

type Outcome = {
  outcome: string;
  order_id: string | null;
  order_number: string | null;
  order_prefix: string | null;
  order_token: string | null;
  order_total: string | null;
};

function submitIn(tx: Transaction, s: Submit) {
  return tx.execute<Outcome>(sql`select * from app.submit_order(
    ${s.slug}, ${s.buyerId ?? null}::uuid, ${s.session ?? randomUUID()}::uuid,
    ${JSON.stringify(s.lines)}::jsonb,
    ${JSON.stringify(s.details ?? details)}::jsonb, ${s.expected}::bigint)`);
}

async function submitAsGuest(s: Submit) {
  return (await withGuest(({ tx }) => submitIn(tx, s)))[0]!;
}

async function submitAs(userId: string, s: Submit) {
  return (await withUser(userId, ({ tx }) => submitIn(tx, s)))[0]!;
}

describe("app.submit_order", () => {
  it("saves a guest order at Retail with copies, a number, activity and an event", async () => {
    const s = await store("Lanka Lighting");
    const session = randomUUID();
    const result = await submitAsGuest({
      slug: s.slug,
      session,
      lines: [
        { variantId: s.lamp.variantId, quantity: 2 },
        { variantId: s.bulb.variantId, quantity: 12 },
      ],
      expected: 2 * 1_000_00 + 12 * 333,
    });
    expect(result).toMatchObject({ outcome: "created", order_prefix: "LA" });
    expect(Number(result.order_number)).toBe(1);

    const [order] = await admin().execute<Record<string, unknown>>(
      sql`select * from orders where id = ${result.order_id}`,
    );
    expect(order).toMatchObject({
      business_id: s.businessId,
      buyer_business_id: null,
      source: "guest",
      status: "pending",
      customer_name: "Nimal Perera",
      shop_name: "Nimal Stores",
      delivery_method: "pickup",
      delivery_address: null,
      store_name: "Lanka Lighting",
      price_list_name: "Retail",
      price_list_label: "Retail",
      trade: false,
      delivery_fee: "0",
      total: String(2 * 1_000_00 + 12 * 333),
    });
    const items = await admin().execute(sql`select product_name, variant_label, unit_price,
      quantity, line_total from order_items where order_id = ${result.order_id} order by position`);
    expect(items).toEqual([
      {
        product_name: "Lamp",
        variant_label: "Size: L",
        unit_price: "100000",
        quantity: 2,
        line_total: "200000",
      },
      {
        product_name: "Bulb",
        variant_label: "Size: L",
        unit_price: "333",
        quantity: 12,
        line_total: "3996",
      },
    ]);
    const activity = await admin().execute(
      sql`select kind, actor_user_id from order_activity where order_id = ${result.order_id}`,
    );
    expect(activity).toEqual([{ kind: "created", actor_user_id: null }]);
    const events = await admin().execute(
      sql`select kind from analytics_events where business_id = ${s.businessId} and session_id = ${session}`,
    );
    expect(events).toEqual([{ kind: "order_submitted" }]);

    // Later edits to the product never change the order.
    await admin().execute(
      sql`update product_variants set retail_price = 1 where id = ${s.lamp.variantId}`,
    );
    await admin().execute(sql`update products set name = 'Renamed' where id = ${s.lamp.productId}`);
    const [line] = await admin().execute(sql`select product_name, unit_price from order_items
      where order_id = ${result.order_id} and position = 1`);
    expect(line).toEqual({ product_name: "Lamp", unit_price: "100000" });
  });

  it("prices an approved buyer's order from their list, the same way as takePercentOff", async () => {
    const s = await store();
    const wholesaler = await approvedBuyer(s, s.wholesaleId);
    const result = await submitAs(wholesaler.userId, {
      slug: s.slug,
      buyerId: wholesaler.businessId,
      lines: [{ variantId: s.bulb.variantId, quantity: 12 }],
      expected: 12 * takePercentOff(333, 2000),
    });
    expect(result.outcome).toBe("created");
    const [order] = await admin().execute(sql`select source, buyer_business_id, buyer_user_id,
      price_list_name, price_list_label, trade from orders where id = ${result.order_id}`);
    expect(order).toEqual({
      source: "business",
      buyer_business_id: wholesaler.businessId,
      buyer_user_id: wholesaler.userId,
      price_list_name: "Wholesale",
      price_list_label: "Wholesale price",
      trade: true,
    });

    // An entered price wins; a product without one falls back to Retail.
    const reseller = await approvedBuyer(s, s.resellerId);
    await admin().execute(sql`insert into prices (business_id, price_list_id, variant_id, price)
      values (${s.businessId}, ${s.resellerId}, ${s.lamp.variantId}, 650_00)`);
    const entered = await submitAs(reseller.userId, {
      slug: s.slug,
      buyerId: reseller.businessId,
      lines: [
        { variantId: s.lamp.variantId, quantity: 1 },
        { variantId: s.bulb.variantId, quantity: 12 },
      ],
      expected: 650_00 + 12 * 333,
    });
    expect(entered.outcome).toBe("created");
  });

  it("refuses what the buyer may not do and changes nothing", async () => {
    const s = await store();
    const lines = [{ variantId: s.lamp.variantId, quantity: 1 }];
    const expected = 1_000_00;

    expect((await submitAsGuest({ slug: "no-such-store", lines, expected })).outcome).toBe(
      "refused",
    );
    // The seller's own members.
    expect((await submitAs(s.userId, { slug: s.slug, lines, expected })).outcome).toBe("refused");
    const staff = await addMember(s.businessId, "staff");
    expect((await submitAs(staff, { slug: s.slug, lines, expected })).outcome).toBe("refused");
    // A buyer business the caller is not a member of, or as a guest.
    const other = await createBusiness({ name: "Other" });
    const stranger = await createBusiness({ name: "Stranger" });
    expect(
      (
        await submitAs(stranger.userId, {
          slug: s.slug,
          buyerId: other.businessId,
          lines,
          expected,
        })
      ).outcome,
    ).toBe("refused");
    expect(
      (await submitAsGuest({ slug: s.slug, buyerId: other.businessId, lines, expected })).outcome,
    ).toBe("refused");
    // A buyer without approved access pays Retail: a trade total is "changed".
    expect(
      (
        await submitAs(other.userId, {
          slug: s.slug,
          buyerId: other.businessId,
          lines,
          expected: takePercentOff(1_000_00, 2000),
        })
      ).outcome,
    ).toBe("changed");

    const hidden = await product(s.businessId, "Hidden", 100, { status: "hidden" });
    const empty = await product(s.businessId, "Empty", 100, { stock: 0 });
    const elsewhere = await store("Elsewhere");
    for (const variantId of [hidden.variantId, empty.variantId, elsewhere.lamp.variantId]) {
      expect(
        (await submitAsGuest({ slug: s.slug, lines: [{ variantId, quantity: 1 }], expected: 100 }))
          .outcome,
      ).toBe("unavailable");
    }
    // Minimum 12, packs of 6: 6 and 15 break the rules, 18 is fine.
    for (const quantity of [6, 15]) {
      expect(
        (
          await submitAsGuest({
            slug: s.slug,
            lines: [{ variantId: s.bulb.variantId, quantity }],
            expected: quantity * 333,
          })
        ).outcome,
      ).toBe("quantity");
    }
    // The store offers pickup only (the default).
    expect(
      (
        await submitAsGuest({
          slug: s.slug,
          lines,
          expected,
          details: { ...details, method: "delivery", address: "12 Main St" },
        })
      ).outcome,
    ).toBe("method");

    expect(
      await admin().execute(sql`select count(*)::int as count from orders
        where business_id = ${s.businessId}`),
    ).toEqual([{ count: 0 }]);
    expect(
      await admin().execute(sql`select next_order_no::int as next from businesses
        where id = ${s.businessId}`),
    ).toEqual([{ next: 1 }]);
  });

  it("adds the delivery fee unless the order reaches the free-delivery amount", async () => {
    const s = await store("Lanka Lighting", {
      pickup: false,
      delivery: true,
      deliveryFee: 350_00,
      freeDeliveryOver: 2_000_00,
      orderPrefix: "LLX",
    });
    const delivery = { ...details, method: "delivery", address: "12 Main St, Galle" };
    const lines = [{ variantId: s.lamp.variantId, quantity: 1 }];
    expect((await submitAsGuest({ slug: s.slug, lines, expected: 1_000_00 })).outcome).not.toBe(
      "created",
    );
    const paid = await submitAsGuest({
      slug: s.slug,
      lines,
      details: delivery,
      expected: 1_350_00,
    });
    expect(paid).toMatchObject({ outcome: "created", order_prefix: "LLX" });
    const free = await submitAsGuest({
      slug: s.slug,
      lines: [{ variantId: s.lamp.variantId, quantity: 2 }],
      details: delivery,
      expected: 2_000_00,
    });
    expect(free.outcome).toBe("created");
    expect(Number(free.order_number)).toBe(2);
    // Pickup is turned off for this store.
    expect((await submitAsGuest({ slug: s.slug, lines, expected: 1_000_00 })).outcome).toBe(
      "method",
    );
  });

  it("rejects malformed input", async () => {
    const s = await store();
    const good = { variantId: s.lamp.variantId, quantity: 1 };
    const cases: Partial<Submit>[] = [
      { lines: [] },
      { lines: [good, good] },
      { lines: [{ variantId: "not-a-uuid", quantity: 1 }] },
      { lines: [{ variantId: s.lamp.variantId, quantity: 0 }] },
      { lines: [{ variantId: s.lamp.variantId, quantity: 1.5 }] },
      { details: { ...details, name: "Nimal\u202ePerera" } },
      { details: { ...details, shopName: "Line\nbreak" } },
      { details: { ...details, phone: "077 123 4567" } },
      { details: { ...details, name: " " } },
      { details: { ...details, method: "delivery", address: "" } },
    ];
    for (const extra of cases) {
      await expectDatabaseError(
        withGuest(({ tx }) =>
          submitIn(tx, { slug: s.slug, lines: [good], expected: 1_000_00, ...extra }),
        ),
        /order|line|token/,
      );
    }
  });

  it("gives parallel submits unique numbers without gaps", async () => {
    const s = await store();
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        submitAsGuest({
          slug: s.slug,
          lines: [{ variantId: s.lamp.variantId, quantity: 1 }],
          expected: 1_000_00,
        }),
      ),
    );
    expect(results.map((r) => Number(r.order_number)).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it("is limited per session", async () => {
    const s = await store();
    const session = randomUUID();
    const outcomes: string[] = [];
    for (let i = 0; i < 11; i += 1) {
      outcomes.push(
        (
          await submitAsGuest({
            slug: s.slug,
            session,
            lines: [{ variantId: s.lamp.variantId, quantity: 1 }],
            expected: 1_000_00,
          })
        ).outcome,
      );
    }
    expect(outcomes.filter((o) => o === "created")).toHaveLength(10);
    expect(outcomes.at(-1)).toBe("limited");

    // Probes that save nothing spend only their own session's limit, never the
    // store's: after them the store still has its 300 an hour minus real orders.
    for (let i = 0; i < 20; i += 1) {
      const probe = await submitAsGuest({
        slug: s.slug,
        lines: [{ variantId: s.lamp.variantId, quantity: 1 }],
        expected: 0,
      });
      expect(probe.outcome).toBe("changed");
    }
    const [{ count }] = (await admin().execute(sql`select coalesce(sum(count), 0)::int as count
      from rate_limits where key = ${`order-submit:store:${s.businessId}`}`)) as unknown as [
      { count: number },
    ];
    expect(count).toBe(10);
  });

  it("prices revoked, declined and other stores' buyers at Retail", async () => {
    const s = await store();
    const elsewhere = await store("Elsewhere");
    const lines = [{ variantId: s.lamp.variantId, quantity: 1 }];
    const trade = takePercentOff(1_000_00, 2000);
    const approvedElsewhere = await approvedBuyer(elsewhere, elsewhere.wholesaleId);
    const cases = [approvedElsewhere];
    for (const status of ["requested", "declined", "revoked"]) {
      const business = await createBusiness({ name: `Buyer ${status}` });
      await admin().execute(sql`insert into trade_access
          (business_id, buyer_business_id, status, decided_at)
        values (${s.businessId}, ${business.businessId}, ${status},
          ${status === "requested" ? null : sql`now()`})`);
      cases.push(business);
    }
    for (const buyer of cases) {
      const asTrade = await submitAs(buyer.userId, {
        slug: s.slug,
        buyerId: buyer.businessId,
        lines,
        expected: trade,
      });
      expect(asTrade.outcome).toBe("changed");
      const atRetail = await submitAs(buyer.userId, {
        slug: s.slug,
        buyerId: buyer.businessId,
        lines,
        expected: 1_000_00,
      });
      expect(atRetail.outcome).toBe("created");
    }
  });

  it("gives a rolled-back submit's number back", async () => {
    const s = await store();
    const lines = [{ variantId: s.lamp.variantId, quantity: 1 }];
    await expect(
      withGuest(async ({ tx }) => {
        await submitIn(tx, { slug: s.slug, lines, expected: 1_000_00 });
        throw new Error("checkout failed after the order was made");
      }),
    ).rejects.toThrow(/checkout failed/);
    const next = await submitAsGuest({ slug: s.slug, lines, expected: 1_000_00 });
    expect(Number(next.order_number)).toBe(1);
  });
});

async function order(s: Store) {
  const result = await submitAsGuest({
    slug: s.slug,
    lines: [
      { variantId: s.lamp.variantId, quantity: 2 },
      { variantId: s.bulb.variantId, quantity: 12 },
    ],
    expected: 2 * 1_000_00 + 12 * 333,
  });
  return result.order_id!;
}

describe("orders, lines and activity", () => {
  it("are visible and changeable only inside the seller", async () => {
    const a = await store("Seller A");
    const b = await store("Seller B");
    const orderA = await order(a);
    const orderB = await order(b);

    await withBusiness(a.businessId, a.userId, async ({ tx }) => {
      const ids = await tx.execute(sql`select id from orders`);
      expect(ids).toEqual([{ id: orderA }]);
      expect(await tx.execute(sql`select id from order_items where order_id = ${orderB}`)).toEqual(
        [],
      );
      expect(
        await tx.execute(sql`select id from order_activity where order_id = ${orderB}`),
      ).toEqual([]);
      const updated = await tx.execute(
        sql`update orders set discount = 1, total = total - 1 where id = ${orderB} returning id`,
      );
      expect(updated).toEqual([]);
      expect(
        await tx.execute(sql`delete from order_items where order_id = ${orderB} returning id`),
      ).toEqual([]);
      expect(
        await tx.execute(sql`update order_items set quantity = 1, line_total = unit_price
          where order_id = ${orderB} returning id`),
      ).toEqual([]);
    });
    // Copied and identifying columns are never changed by members, and the analytics
    // session is never readable by them.
    for (const statement of [
      sql`update orders set token = token where id = ${orderA}`,
      sql`update orders set buyer_business_id = null where id = ${orderA}`,
      sql`update orders set business_id = business_id where id = ${orderA}`,
      sql`update orders set delivery_fee = 0 where id = ${orderA}`,
      sql`update orders set confirmed_at = now() where id = ${orderA}`,
      sql`update orders set customer_phone = '94770000000' where id = ${orderA}`,
      sql`update order_items set unit_price = 1 where order_id = ${orderA}`,
      sql`update order_items set order_id = order_id where order_id = ${orderA}`,
      sql`select session_id from orders`,
      sql`update order_activity set kind = 'note'`,
      sql`delete from order_activity`,
    ]) {
      await expectDatabaseError(
        withBusiness(a.businessId, a.userId, ({ tx }) => tx.execute(statement)),
        /permission denied/,
      );
    }
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`insert into order_activity (business_id, order_id, actor_user_id, kind)
          values (${b.businessId}, ${orderB}, ${a.userId}, 'note')`),
      ),
      /row-level security/,
    );
    // Activity is written only as yourself, and "created" only by the submit.
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`insert into order_activity (business_id, order_id, actor_user_id, kind)
          values (${a.businessId}, ${orderA}, ${b.userId}, 'note')`),
      ),
      /row-level security/,
    );
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`insert into order_activity (business_id, order_id, actor_user_id, kind)
          values (${a.businessId}, ${orderA}, ${a.userId}, 'created')`),
      ),
      /row-level security/,
    );
    // Nobody inserts orders or lines directly, and orders are never deleted.
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`insert into order_items (business_id, order_id, product_name, sku,
          unit_price, quantity, line_total) values (${a.businessId}, ${orderA}, 'x', 'x', 1, 1, 1)`),
      ),
      /permission denied/,
    );
    await expectDatabaseError(
      withBusiness(a.businessId, a.userId, ({ tx }) =>
        tx.execute(sql`delete from orders where id = ${orderA}`),
      ),
      /permission denied/,
    );
    // Without a business, nothing is visible.
    const seen = await withGuest(({ tx }) =>
      tx.execute(sql`select (select count(*) from orders) as orders,
        (select count(*) from order_items) as items, (select count(*) from order_activity) as activity`),
    );
    expect(seen).toEqual([{ orders: "0", items: "0", activity: "0" }]);
  });

  it("move only along the allowed statuses and change only while pending", async () => {
    const s = await store();
    const id = await order(s);
    const as = <T>(fn: (tx: Transaction) => Promise<T>) =>
      withBusiness(s.businessId, s.userId, ({ tx }) => fn(tx));

    await expectDatabaseError(
      as((tx) => tx.execute(sql`update orders set status = 'completed' where id = ${id}`)),
      /cannot move from pending to completed/,
    );
    await expectDatabaseError(
      as((tx) => tx.execute(sql`update orders set status = 'declined' where id = ${id}`)),
      /check constraint/,
    );
    // The subtotal must match the lines at commit, and one line must remain.
    await expectDatabaseError(
      as((tx) => tx.execute(sql`update orders set subtotal = 1, total = 1 where id = ${id}`)),
      /subtotal does not match/,
    );
    await expectDatabaseError(
      as(async (tx) => {
        await tx.execute(sql`delete from order_items where order_id = ${id}`);
        await tx.execute(sql`update orders set subtotal = 0, total = 0 where id = ${id}`);
      }),
      /subtotal does not match/,
    );
    // A real edit: remove the bulbs, one lamp less, Rs 100 off.
    await as(async (tx) => {
      await tx.execute(sql`delete from order_items where order_id = ${id} and position = 2`);
      await tx.execute(sql`update order_items set quantity = 1, line_total = unit_price
        where order_id = ${id}`);
      await tx.execute(sql`update orders set subtotal = 100000, discount = 10000, total = 90000
        where id = ${id}`);
    });

    await as((tx) => tx.execute(sql`update orders set status = 'confirmed' where id = ${id}`));
    const [confirmed] = await admin().execute<{ confirmed_at: Date | null; session_id: string }>(
      sql`select confirmed_at, session_id from orders where id = ${id}`,
    );
    expect(confirmed!.confirmed_at).not.toBeNull();
    const events = await admin().execute(sql`select kind from analytics_events
      where session_id = ${confirmed!.session_id} order by occurred_at`);
    expect(events).toEqual([{ kind: "order_submitted" }, { kind: "order_confirmed" }]);

    await expectDatabaseError(
      as((tx) => tx.execute(sql`update orders set discount = 0, total = 100000 where id = ${id}`)),
      /only a pending order/,
    );
    await expectDatabaseError(
      as((tx) =>
        tx.execute(sql`update order_items set quantity = 2, line_total = unit_price * 2
        where order_id = ${id}`),
      ),
      /only a pending order/,
    );
    await expectDatabaseError(
      as((tx) => tx.execute(sql`update orders set status = 'pending' where id = ${id}`)),
      /cannot move from confirmed to pending/,
    );
    await as((tx) =>
      tx.execute(sql`update orders set status = 'cancelled', cancel_reason = 'Out of stock'
        where id = ${id}`),
    );
    await expectDatabaseError(
      as((tx) => tx.execute(sql`update orders set status = 'completed' where id = ${id}`)),
      /cannot move from cancelled/,
    );
    await expectDatabaseError(
      as((tx) => tx.execute(sql`update orders set cancel_reason = 'Changed' where id = ${id}`)),
      /reason is set only with its status change/,
    );
    // The database wrote the history of every move, with who and why.
    const history = await admin().execute(sql`select kind, actor_user_id, details
      from order_activity where order_id = ${id} order by created_at`);
    expect(history).toEqual([
      { kind: "created", actor_user_id: null, details: {} },
      { kind: "confirmed", actor_user_id: s.userId, details: {} },
      { kind: "cancelled", actor_user_id: s.userId, details: { reason: "Out of stock" } },
    ]);
    await expectDatabaseError(
      as((tx) =>
        tx.execute(sql`insert into order_activity (business_id, order_id, actor_user_id, kind)
          values (${s.businessId}, ${id}, ${s.userId}, 'confirmed')`),
      ),
      /row-level security/,
    );
  });
});

describe("deleting from the catalog", () => {
  it("keeps a confirmed order's lines when their product is deleted", async () => {
    const s = await store();
    const id = await order(s);
    await withBusiness(s.businessId, s.userId, ({ tx }) =>
      tx.execute(sql`update orders set status = 'confirmed' where id = ${id}`),
    );
    // The seller deletes the lamp; the order's copy stays, without the variant link.
    await withBusiness(s.businessId, s.userId, ({ tx }) =>
      tx.execute(sql`delete from products where id = ${s.lamp.productId}`),
    );
    const lines = await admin().execute(sql`select product_name, variant_id, quantity
      from order_items where order_id = ${id} order by position`);
    expect(lines).toEqual([
      { product_name: "Lamp", variant_id: null, quantity: 2 },
      { product_name: "Bulb", variant_id: s.bulb.variantId, quantity: 12 },
    ]);
    // Other changes to a confirmed order's lines are still refused.
    await expectDatabaseError(
      withBusiness(s.businessId, s.userId, ({ tx }) =>
        tx.execute(sql`update order_items set quantity = 13, line_total = unit_price * 13
          where order_id = ${id} and position = 2`),
      ),
      /only a pending order can be edited/,
    );
  });
});

describe("buyer reads", () => {
  it("show an order by its token only, with buyer-safe fields", async () => {
    const s = await store();
    const { order_token: orderToken } = await submitAsGuest({
      slug: s.slug,
      lines: [{ variantId: s.lamp.variantId, quantity: 1 }],
      expected: 1_000_00,
    });
    // Made by the database: 43 URL-safe characters, different every time.
    expect(orderToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await withGuest(({ tx }) =>
      tx.execute<Record<string, unknown>>(sql`select * from app.order_by_token(${orderToken})`),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      number: "1",
      status: "pending",
      store_slug: s.slug,
      store_time_zone: "Asia/Colombo",
      price_list_label: "Retail",
      lines: [{ productName: "Lamp", quantity: 1, unitPrice: 100000, lineTotal: 100000 }],
    });
    // Never the seller's list name, the session or internal ids.
    for (const key of [
      "price_list_name",
      "session_id",
      "business_id",
      "id",
      "token",
      "buyer_user_id",
    ]) {
      expect(rows[0]).not.toHaveProperty(key);
    }
    const token = orderToken!;
    const changed = `${token.slice(0, 42)}${token.endsWith("A") ? "B" : "A"}`;
    for (const wrong of [token.slice(0, 42), changed, "", "%"]) {
      expect(
        await withGuest(({ tx }) => tx.execute(sql`select * from app.order_by_token(${wrong})`)),
      ).toEqual([]);
    }
  });

  it("list a buyer business's purchases for its members only", async () => {
    const s = await store();
    const buyer = await approvedBuyer(s, s.wholesaleId);
    await submitAs(buyer.userId, {
      slug: s.slug,
      buyerId: buyer.businessId,
      lines: [{ variantId: s.lamp.variantId, quantity: 1 }],
      expected: takePercentOff(1_000_00, 2000),
    });
    const mine = await withUser(buyer.userId, ({ tx }) =>
      tx.execute(sql`select store_name, total, total_count
        from app.my_purchases(${buyer.businessId}, 20, 0)`),
    );
    expect(mine).toEqual([{ store_name: "Lanka Lighting", total: "80000", total_count: "1" }]);

    const stranger = await createBusiness({ name: "Stranger" });
    expect(
      await withUser(stranger.userId, ({ tx }) =>
        tx.execute(sql`select * from app.my_purchases(${buyer.businessId}, 20, 0)`),
      ),
    ).toEqual([]);
    for (const [size, offset] of [
      [0, 0],
      [101, 0],
      [20, -1],
    ]) {
      await expectDatabaseError(
        withUser(buyer.userId, ({ tx }) =>
          tx.execute(sql`select * from app.my_purchases(${buyer.businessId}, ${size}, ${offset})`),
        ),
        /page out of range/,
      );
    }
    // The seller's members cannot read it as the buyer either.
    expect(
      await withUser(s.userId, ({ tx }) =>
        tx.execute(sql`select * from app.my_purchases(${buyer.businessId}, 20, 0)`),
      ),
    ).toEqual([]);
  });

  it("list a person's own purchases only to them, outside any business", async () => {
    const s = await store();
    const person = await createUser();
    await submitAs(person.id, {
      slug: s.slug,
      buyerId: null,
      lines: [{ variantId: s.lamp.variantId, quantity: 1 }],
      expected: 1_000_00,
    });
    const read = sql`select * from app.my_own_purchases(20, 0)`;
    const rows = await withUser(person.id, ({ tx }) => tx.execute(read));
    expect(rows).toHaveLength(1);
    // The same fields as a business's purchases: no name, phone, address or note.
    expect(Object.keys(rows[0]!)).toEqual([
      "token",
      "number",
      "number_prefix",
      "status",
      "store_name",
      "total",
      "currency",
      "submitted_at",
      "total_count",
    ]);
    expect(await withGuest(({ tx }) => tx.execute(read))).toEqual([]);
    expect(await withUser(s.userId, ({ tx }) => tx.execute(read))).toEqual([]);
    expect(await withBusiness(s.businessId, s.userId, ({ tx }) => tx.execute(read))).toEqual([]);
    const own = await createBusiness({ name: "Later" });
    await admin().execute(sql`insert into memberships (business_id, user_id, role)
      values (${own.businessId}, ${person.id}, 'owner')`);
    expect(await withBusiness(own.businessId, person.id, ({ tx }) => tx.execute(read))).toEqual([]);
    for (const [size, offset] of [
      [0, 0],
      [101, 0],
      [20, -1],
    ]) {
      await expectDatabaseError(
        withUser(person.id, ({ tx }) =>
          tx.execute(sql`select * from app.my_own_purchases(${size}, ${offset})`),
        ),
        /page out of range/,
      );
    }
  });
});

describe("app.store_checkout", () => {
  const read = (slug: string) =>
    withStore(slug, ({ tx }) =>
      tx.execute<{
        pickup: boolean;
        delivery: boolean;
        delivery_fee: string;
        free_delivery_over: string | null;
        message_template: string | null;
      }>(sql`select * from app.store_checkout()`),
    );

  it("gives the store's methods, delivery amounts and message and nothing else", async () => {
    const s = await store();
    const other = await store();
    await admin().execute(sql`update businesses set settings = jsonb_set(settings, '{checkout}',
        '{"pickup": false, "delivery": true, "deliveryFee": 45000, "freeDeliveryOver": 2000000,
          "orderPrefix": "SECRET", "messageTemplate": "x"}')
      where id = ${s.businessId}`);
    const [row] = await read(s.slug);
    expect(row).toEqual({
      pickup: false,
      delivery: true,
      delivery_fee: "45000",
      free_delivery_over: "2000000",
      message_template: "x",
    });
    // Defaults, and the other store's settings stay its own.
    expect((await read(other.slug))[0]).toEqual({
      pickup: true,
      delivery: false,
      delivery_fee: "0",
      free_delivery_over: null,
      message_template: null,
    });
  });

  it("returns nothing outside a store context", async () => {
    const s = await store();
    const rows = await withBusiness(s.businessId, s.userId, ({ tx }) =>
      tx.execute(sql`select * from app.store_checkout()`),
    );
    expect(rows).toHaveLength(0);
    const asUser = await withUser(s.userId, ({ tx }) =>
      tx.execute(sql`select * from app.store_checkout()`),
    );
    expect(asUser).toHaveLength(0);
    const asGuest = await withGuest(({ tx }) =>
      tx.execute(sql`select * from app.store_checkout()`),
    );
    expect(asGuest).toHaveLength(0);
  });
});

describe("app.record_store_event", () => {
  it("takes the new beacon kinds and never the order events", async () => {
    const s = await store();
    const hidden = await product(s.businessId, "Hidden", 100, { status: "hidden" });
    const session = randomUUID();
    const record = (kind: string, productId: string | null, sessionId = session) =>
      // As recordStoreEvent in src/lib/tenancy.ts does: the store set, nothing else.
      withGuest(async ({ tx }) => {
        await tx.execute(sql`select set_config('app.store_id', ${s.businessId}, true)`);
        return tx.execute<{ ok: boolean }>(
          sql`select app.record_store_event(${sessionId}::uuid, ${kind}, ${productId}::uuid) as ok`,
        );
      }).then((rows) => rows[0]!.ok);
    // Cart and checkout events need a counted visit in the same session.
    expect(await record("add_to_cart", s.lamp.productId)).toBe(false);
    expect(await record("checkout_started", null)).toBe(false);
    expect(await record("visit", null)).toBe(true);
    expect(await record("add_to_cart", s.lamp.productId)).toBe(true);
    expect(await record("checkout_started", null)).toBe(true);
    expect(await record("add_to_cart", null)).toBe(false);
    expect(await record("add_to_cart", hidden.productId)).toBe(false);
    expect(await record("checkout_started", s.lamp.productId)).toBe(false);
    expect(await record("order_submitted", null)).toBe(false);
    expect(await record("order_confirmed", null)).toBe(false);
    // Another session, or another store's visit, does not count.
    expect(await record("add_to_cart", s.lamp.productId, randomUUID())).toBe(false);
  });
});

describe("submit prices agree with resolvePrices", () => {
  it("for entered prices, percentages that round, zero and the largest Retail", async () => {
    const seller = await createBusiness({ name: "Agreement" });
    const [list] = await admin()
      .insert(priceLists)
      .values([
        { businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true },
        { businessId: seller.businessId, name: "Odd", label: "Odd price", percentOffBp: 3333 },
      ])
      .returning()
      .then((rows) => rows.slice(1));
    const buyer = await createBusiness({ name: "Agreement buyer" });
    await admin().execute(sql`insert into trade_access
        (business_id, buyer_business_id, status, price_list_id, decided_at)
      values (${seller.businessId}, ${buyer.businessId}, 'approved', ${list!.id}, now())`);
    const retails = [1, 5, 15, 333, 999_99, 0, 100_000_000_000];
    const variants = await Promise.all(
      retails.map((retail, index) => product(seller.businessId, `P${index}`, retail)),
    );
    // One entered price, which wins over the percentage.
    await admin().execute(sql`insert into prices (business_id, price_list_id, variant_id, price)
      values (${seller.businessId}, ${list!.id}, ${variants[3]!.variantId}, 7)`);
    const expected = resolvePrices(
      {
        id: list!.id,
        isRetail: false,
        label: "Odd price",
        percentOffBp: 3333,
        showRetailStrike: false,
      },
      variants.map((v, index) => ({ id: v.variantId, retailPrice: retails[index]! })),
      new Map([[variants[3]!.variantId, 7]]),
    );
    const total = [...expected.values()].reduce((sum, p) => sum + p.price, 0);
    const result = await submitAs(buyer.userId, {
      slug: seller.slug,
      buyerId: buyer.businessId,
      lines: variants.map((v) => ({ variantId: v.variantId, quantity: 1 })),
      expected: total,
    });
    expect(result.outcome).toBe("created");
    const lines = await admin().execute<{ variant_id: string; unit_price: string }>(
      sql`select variant_id, unit_price from order_items where order_id = ${result.order_id}`,
    );
    for (const line of lines) {
      expect(Number(line.unit_price)).toBe(expected.get(line.variant_id)!.price);
    }
  });
});
