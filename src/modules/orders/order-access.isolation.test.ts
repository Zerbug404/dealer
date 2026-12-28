import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "@/lib/db";
import { withBusiness, withGuest, withUser } from "@/lib/tenancy";
import { priceLists } from "@/modules/pricing/schema";
import { addMember, admin, createBusiness, createUser, expectDatabaseError } from "@/test/tenancy";

// Who an order link opens for (migration 0029, decision 0030): what each visitor gets from the
// database, for each kind of order, and which business may replace a link
// (docs/rules/tenancy.md, rules 6 and 8).

type Row = Record<string, unknown>;
type Seller = Awaited<ReturnType<typeof store>>;

const phone = "94771234567";
const secret = () => createHash("sha256").update(randomBytes(32)).digest("hex");

async function store() {
  const seller = await createBusiness({ name: "Lanka Lighting" });
  await admin().execute(sql`update businesses set whatsapp = '+94112345678',
    settings = '{"checkout": {"delivery": true}}' where id = ${seller.businessId}`);
  await admin()
    .insert(priceLists)
    .values({ businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true });
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name)
    values (${productId}, ${seller.businessId}, 'Desk lamp')`);
  await admin()
    .execute(sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
    values (${variantId}, ${seller.businessId}, ${productId}, 'SKU-7', 100000)`);
  return { ...seller, variantId, staffId: await addMember(seller.businessId, "staff") };
}

function as<T>(userId: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return userId ? withUser(userId, ({ tx }) => fn(tx)) : withGuest(({ tx }) => fn(tx));
}
const first = async (userId: string | null, query: SQL): Promise<Row | undefined> =>
  (await as(userId, (tx) => tx.execute<Row>(query)))[0];

type Order = {
  id: string;
  token: string;
  browser: string;
  submission: string;
  recognised: boolean;
};

const submitSql = (s: Seller, buyerId: string | null, submission: string, browser: string | null) =>
  sql`select * from app.submit_order(${s.slug}, ${buyerId}::uuid, ${randomUUID()}::uuid,
    ${JSON.stringify([{ variantId: s.variantId, quantity: 2 }])}::jsonb,
    ${JSON.stringify({
      name: "nimal Perera",
      phone,
      shopName: "Nimal Stores",
      method: "delivery",
      address: "12 Temple Road, Kandy",
      note: "Ring twice",
    })}::jsonb, 200000::bigint, ${submission}::uuid, ${browser})`;

async function place(
  s: Seller,
  buyer: { userId: string; businessId?: string } | null = null,
): Promise<Order> {
  const [browser, submission] = [secret(), randomUUID()];
  const row = await first(
    buyer?.userId ?? null,
    submitSql(s, buyer?.businessId ?? null, submission, browser),
  );
  if (row?.outcome !== "created") throw new Error(String(row?.outcome));
  return {
    id: String(row.order_id),
    token: String(row.order_token),
    recognised: row.order_recognised === true,
    browser,
    submission,
  };
}

const open = (token: string, userId: string | null = null, browser: string | null = null) =>
  first(userId, sql`select * from app.open_order(${token}, ${browser})`);
const bill = (token: string, userId: string | null = null, browser: string | null = null) =>
  first(userId, sql`select * from app.open_order_bill(${token}, ${browser})`);
const check = async (token: string, number: string, browser = secret()) =>
  (await first(null, sql`select app.check_order_number(${token}, ${number}, ${browser}) as answer`))
    ?.answer;
const replace = (businessId: string, userId: string, orderId: string) =>
  withBusiness(businessId, userId, async ({ tx }) => {
    const rows = await tx.execute<{ token: string | null }>(
      sql`select app.replace_order_link(${orderId}::uuid) as token`,
    );
    return rows[0]!.token;
  });
const setStatus = (businessId: string, status: "active" | "suspended") =>
  admin().execute(sql`update businesses set status = ${status} where id = ${businessId}`);
async function issueBill(s: Seller, orderId: string) {
  await admin().execute(sql`update orders set status = 'confirmed' where id = ${orderId}`);
  await withBusiness(s.businessId, s.userId, ({ tx }) =>
    tx.execute(sql`select * from app.issue_bill(${orderId}::uuid)`),
  );
}
const browsers = async (orderId: string) =>
  (await admin().execute<Row>(sql`select * from order_access where order_id = ${orderId}`)).length;

/** The fields with something in them. */
const filled = (row: Row | undefined) =>
  Object.keys(row ?? {})
    .filter((key) => row![key] !== null)
    .sort();

const shortFields = [
  ...["amounts_shown", "customer_initial", "lines", "number", "number_prefix", "shown", "status"],
  ...["store_name", "store_slug", "store_time_zone", "store_whatsapp", "submitted_at", "way_in"],
];
const amountFields = [
  ...["currency", "delivery_fee", "delivery_method", "discount", "price_list_label"],
  ...["subtotal", "total"],
];

describe("opening an order link", () => {
  let s: Seller;
  let buyer: Awaited<ReturnType<typeof createBusiness>>;
  let person: Awaited<ReturnType<typeof createUser>>;
  let orders: Record<"guest" | "own" | "business", Order>;

  beforeAll(async () => {
    s = await store();
    buyer = await createBusiness({ name: "Kandy Traders" });
    person = await createUser();
    orders = {
      guest: await place(s),
      own: await place(s, { userId: person.id }),
      business: await place(s, buyer),
    };
    for (const order of Object.values(orders)) await issueBill(s, order.id);
  });

  it("opens in full only for the buyer and the seller's team", async () => {
    const colleague = await addMember(buyer.businessId, "staff");
    const stranger = await createUser();
    const elsewhere = await createBusiness({ name: "Matara Traders" });
    const { guest, own, business } = orders;
    expect([guest.recognised, own.recognised, business.recognised]).toEqual([true, false, false]);

    const visits: [Order, string | null, string | null, string | null][] = [
      // order, who, the browser's secret, expected viewer
      [guest, null, guest.browser, "buyer"],
      [guest, stranger.id, guest.browser, "buyer"],
      [guest, null, null, null],
      [guest, null, secret(), null],
      [guest, null, own.browser, null],
      [own, person.id, null, "buyer"],
      [own, null, own.browser, null],
      [own, null, guest.browser, null],
      [business, buyer.userId, null, "buyer"],
      [business, colleague, null, "buyer"],
      [business, null, business.browser, null],
      [business, person.id, null, null],
    ];
    for (const order of [guest, own, business]) {
      visits.push([order, s.userId, null, "seller"], [order, s.staffId, null, "seller"]);
      visits.push([order, stranger.id, null, null], [order, elsewhere.userId, null, null]);
    }
    for (const [order, userId, browser, viewer] of visits) {
      const row = await open(order.token, userId, browser);
      expect(row?.viewer).toBe(viewer);
      // The bill follows the order exactly.
      expect((await bill(order.token, userId, browser)) !== undefined).toBe(viewer !== null);
      if (viewer) {
        expect(row).toMatchObject({
          ...{ way_in: null, amounts_shown: true, customer_name: "nimal Perera" },
          ...{ customer_phone: phone, shop_name: "Nimal Stores", note: "Ring twice" },
          ...{ delivery_address: "12 Temple Road, Kandy", total: "200000" },
          order_id: viewer === "seller" ? order.id : null,
        });
      } else {
        expect(filled(row).filter((key) => key !== "confirmed_at")).toEqual(
          [...shortFields, ...amountFields].sort(),
        );
        expect(row?.way_in).toBe(order === business ? "sign_in" : "number");
        expect(row?.customer_initial).toBe("N");
        expect(JSON.stringify(row)).not.toMatch(/Perera|94771234567|Nimal|Temple|Ring|SKU-7/i);
      }
    }
  });

  it("leaves out every amount at business prices or with a discount", async () => {
    const trade = await place(s, buyer);
    await admin().execute(sql`update orders set trade = true, price_list_label = 'Dealer price'
      where id = ${trade.id}`);
    const discounted = await place(s);
    await admin().execute(sql`update orders set discount = 5000, total = total - 5000
      where id = ${discounted.id}`);
    for (const { token } of [trade, discounted]) {
      const row = await open(token);
      expect(filled(row)).toEqual([...shortFields].sort());
      expect(row).toMatchObject({ viewer: null, amounts_shown: false });
      expect(row?.lines).toEqual([
        {
          productName: "Desk lamp",
          variantLabel: "",
          quantity: 2,
          unit: "piece",
          unitPrice: null,
          lineTotal: null,
        },
      ]);
      expect(JSON.stringify(row)).not.toMatch(/Dealer price|100000|200000|195000/);
    }
    expect(await open(trade.token, buyer.userId)).toMatchObject({
      price_list_label: "Dealer price",
      total: "200000",
    });
  });

  it("keeps the seller's reason for the buyer", async () => {
    const order = await place(s);
    await admin().execute(sql`update orders set status = 'declined', decline_reason = 'Owes us'
      where id = ${order.id}`);
    expect(await open(order.token)).toMatchObject({ status: "declined", decline_reason: null });
    expect((await open(order.token, null, order.browser))?.decline_reason).toBe("Owes us");
  });

  it("gives nothing for a malformed or unknown link", async () => {
    const { token, browser } = orders.guest;
    for (const wrong of [randomBytes(32).toString("base64url"), token.slice(1), "", "x' or 1=1"]) {
      expect(await open(wrong, s.userId, browser)).toBeUndefined();
      expect(await bill(wrong, s.userId, browser)).toBeUndefined();
      expect(await check(wrong, phone)).toBe("unknown");
    }
  });

  it("follows the buying business: its suspension, its former members and its removal", async () => {
    const other = await createBusiness({ name: "Galle Electric" });
    const staffId = await addMember(other.businessId, "staff");
    const { token } = await place(s, other);
    await admin().execute(sql`delete from memberships where user_id = ${staffId}`);
    expect((await open(token, staffId))?.viewer).toBeNull();
    await setStatus(other.businessId, "suspended");
    expect((await open(token, other.userId))?.viewer).toBeNull();
    await setStatus(other.businessId, "active");
    expect((await open(token, other.userId))?.viewer).toBe("buyer");
    await admin().execute(sql`update orders set buyer_business_id = null where token = ${token}`);
    expect((await open(token, other.userId))?.viewer).toBeNull();
    expect(await check(token, phone)).toBe("refused");
  });
});

describe("the number check", () => {
  it("opens one order in one browser for 7 days", async () => {
    const s = await store();
    const person = await createUser();
    const other = await place(s);
    for (const order of [await place(s), await place(s, { userId: person.id })]) {
      const browser = secret();
      expect(await check(order.token, "94770000000", browser)).toBe("wrong");
      expect((await open(order.token, null, browser))?.viewer).toBeNull();
      expect(await check(order.token, phone, browser)).toBe("opened");
      expect((await open(order.token, null, browser))?.viewer).toBe("buyer");
      expect((await open(order.token))?.viewer).toBeNull();
      expect((await open(other.token, null, browser))?.viewer).toBeNull();
      const [row] = await admin().execute<Row>(sql`select granted_by,
        expires_at - created_at = interval '7 days' as week
        from order_access where secret_hash = ${browser}`);
      expect(row).toEqual({ granted_by: "number", week: true });
      await admin().execute(sql`update order_access set expires_at = now()
        where secret_hash = ${browser}`);
      expect((await open(order.token, null, browser))?.viewer).toBeNull();
    }
  });

  it("allows 5 tries an hour for a link, also when they arrive at once", async () => {
    const s = await store();
    const order = await place(s);
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, n) => check(order.token, `9477000000${n % 10}`)),
    );
    expect(answers.filter((answer) => answer === "wrong")).toHaveLength(5);
    expect(answers.filter((answer) => answer === "limited")).toHaveLength(7);
    // The right number is refused too, and the ordering browser is not affected.
    expect(await check(order.token, phone)).toBe("limited");
    expect((await open(order.token, null, order.browser))?.viewer).toBe("buyer");
    // The counter names neither the link nor a phone number.
    const keys = await admin().execute<{ key: string }>(
      sql`select key from rate_limits where key like 'order-number:%'`,
    );
    expect(keys.length).toBeGreaterThan(0);
    for (const { key } of keys) expect(key).toMatch(/^order-number:(hour|day):[0-9a-f]{64}$/);
  });

  it("allows 15 tries a day for a link", async () => {
    const s = await store();
    const order = await place(s);
    const day = createHash("sha256").update(order.token).digest("hex");
    for (let hit = 0; hit < 15; hit += 1) {
      await withGuest(({ tx }) =>
        tx.execute(sql`select app.hit_rate_limit(${`order-number:day:${day}`}, 15, 86400)`),
      );
    }
    expect(await check(order.token, phone)).toBe("limited");
  });

  it("never opens an order placed for a business", async () => {
    const s = await store();
    const { token } = await place(s, await createBusiness({ name: "Kandy Traders" }));
    const browser = secret();
    expect(await check(token, phone, browser)).toBe("refused");
    expect((await open(token, null, browser))?.viewer).toBeNull();
  });

  it("refuses input that is not a number and a hash", async () => {
    const s = await store();
    const { token } = await place(s);
    await expectDatabaseError(check(token, "+94 77 123 4567"), /not a number check/);
    await expectDatabaseError(check(token, phone, "secret"), /not a number check/);
  });

  it("keeps 10 browsers for an order: the one that ordered, then the newest", async () => {
    const s = await store();
    const order = await place(s);
    await admin().execute(sql`update order_access set created_at = now() - interval '1 day'
      where order_id = ${order.id}`);
    await admin().execute(sql`insert into order_access
        (business_id, order_id, secret_hash, granted_by, expires_at, created_at)
      select ${s.businessId}, ${order.id}, encode(sha256(n::text::bytea), 'hex'), 'number',
        now() + interval '1 day', now() - n * interval '1 hour' from generate_series(1, 9) n`);
    expect((await open(order.token, null, order.browser))?.viewer).toBe("buyer");
    const newest = secret();
    expect(await check(order.token, phone, newest)).toBe("opened");
    expect(await browsers(order.id)).toBe(10);
    expect((await open(order.token, null, order.browser))?.viewer).toBe("buyer");
    expect((await open(order.token, null, newest))?.viewer).toBe("buyer");
    const left = await admin().execute<{ hash: string }>(sql`select secret_hash as hash
      from order_access where order_id = ${order.id}`);
    const oldest = createHash("sha256").update("9").digest("hex");
    expect(left.map((row) => row.hash)).not.toContain(oldest);
  });
});

describe("replacing a link", () => {
  it("stops the old link and every recognised browser", async () => {
    const s = await store();
    const person = await createUser();
    const order = await place(s, { userId: person.id });
    await issueBill(s, order.id);
    const browser = secret();
    await check(order.token, phone, browser);
    const [before] = await admin().execute<Row>(sql`select to_jsonb(o) - 'token' - 'updated_at' as o
      from orders o where id = ${order.id}`);

    const token = await replace(s.businessId, s.staffId, order.id);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toBe(order.token);
    for (const who of [null, person.id, s.userId]) {
      expect(await open(order.token, who, browser)).toBeUndefined();
      expect(await bill(order.token, who, browser)).toBeUndefined();
    }
    expect(await check(order.token, phone)).toBe("unknown");
    expect(await browsers(order.id)).toBe(0);
    expect((await open(token!, null, browser))?.viewer).toBeNull();
    expect((await open(token!, person.id))?.viewer).toBe("buyer");
    expect(await check(token!, phone)).toBe("opened");
    // The buyer's own list has the new link, and nothing else about the order changed.
    const own = await first(person.id, sql`select token from app.my_own_purchases(10, 0)`);
    expect(own?.token).toBe(token);
    const [after] = await admin().execute<Row>(sql`select to_jsonb(o) - 'token' - 'updated_at' as o
      from orders o where id = ${order.id}`);
    expect(after).toEqual(before);
    const activity = await admin().execute<Row>(sql`select actor_user_id, details
      from order_activity where order_id = ${order.id} and kind = 'link_replaced'`);
    expect([...activity]).toEqual([{ actor_user_id: s.staffId, details: {} }]);
  });

  it("is only for active members of the selling business", async () => {
    const [a, b] = [await store(), await store()];
    const buyer = await createBusiness({ name: "Kandy Traders" });
    const order = await place(a, buyer);
    expect(await replace(b.businessId, b.userId, order.id)).toBeNull();
    expect(await replace(buyer.businessId, buyer.userId, order.id)).toBeNull();
    for (const userId of [null, a.userId, buyer.userId]) {
      await expectDatabaseError(
        first(userId, sql`select app.replace_order_link(${order.id}::uuid)`),
        /not a member of this business/,
      );
    }
    await setStatus(a.businessId, "suspended");
    await expect(replace(a.businessId, a.userId, order.id)).rejects.toThrow();
    await setStatus(a.businessId, "active");
    expect((await open(order.token, buyer.userId))?.viewer).toBe("buyer");
  });
});

describe("a checkout sent again", () => {
  it("recognises the browser again, and gives no link once it was replaced", async () => {
    const s = await store();
    const order = await place(s);
    const retry = secret();
    expect(await first(null, submitSql(s, null, order.submission, retry))).toMatchObject({
      ...{ outcome: "saved", order_token: order.token, order_recognised: true },
    });
    expect((await open(order.token, null, retry))?.viewer).toBe("buyer");
    expect((await open(order.token, null, order.browser))?.viewer).toBe("buyer");

    const token = await replace(s.businessId, s.userId, order.id);
    const lines = JSON.stringify([{ variantId: s.variantId, quantity: 2 }]);
    const found = sql`${s.slug}, ${order.submission}::uuid, null::uuid, ${lines}::jsonb, null::jsonb`;
    for (const query of [
      submitSql(s, null, order.submission, secret()),
      sql`select * from app.find_submission(${found}, ${secret()})`,
      sql`select * from app.find_submission(${found})`,
    ]) {
      const row = await first(null, query);
      expect(row).toMatchObject({ outcome: "saved", order_token: null, order_id: order.id });
      expect(row?.order_recognised ?? false).toBe(false);
      expect(JSON.stringify(row)).not.toContain(token);
    }
    expect(await browsers(order.id)).toBe(0);
  });

  it("recognises no browser for a signed-in person's order", async () => {
    const s = await store();
    const person = await createUser();
    const order = await place(s, { userId: person.id });
    const again = await first(person.id, submitSql(s, null, order.submission, secret()));
    expect(again).toMatchObject({ outcome: "saved", order_recognised: false });
    expect(await browsers(order.id)).toBe(0);
  });
});

describe("while the seller is suspended", () => {
  it("shows a link alone only the way in, and the buyer everything", async () => {
    const [s, other] = [await store(), await store()];
    const person = await createUser();
    const buyer = await createBusiness({ name: "Kandy Traders" });
    const guest = await place(s);
    const own = await place(s, { userId: person.id });
    const business = await place(s, buyer);
    const elsewhere = await place(other);
    for (const order of [guest, own, business]) await issueBill(s, order.id);
    const full = await open(guest.token, null, guest.browser);
    const short = await open(guest.token);

    await setStatus(s.businessId, "suspended");
    for (const [order, way] of [
      [guest, "number"],
      [own, "number"],
      [business, "sign_in"],
    ] as const) {
      for (const who of [null, s.userId, s.staffId]) {
        const row = await open(order.token, who);
        expect(filled(row)).toEqual(["amounts_shown", "shown", "way_in"]);
        expect(row).toMatchObject({ shown: false, amounts_shown: false, way_in: way });
        expect(await bill(order.token, who)).toBeUndefined();
      }
    }
    expect(await open(guest.token, null, guest.browser)).toEqual(full);
    expect(await bill(guest.token, null, guest.browser)).toBeDefined();
    expect(await bill(own.token, person.id)).toBeDefined();
    expect(await bill(business.token, buyer.userId)).toBeDefined();
    const browser = secret();
    expect(await check(guest.token, "94770000000", browser)).toBe("wrong");
    expect(await check(guest.token, phone, browser)).toBe("opened");
    expect(await bill(guest.token, null, browser)).toBeDefined();
    expect(await check(business.token, phone)).toBe("refused");
    expect((await open(elsewhere.token))?.shown).toBe(true);

    await setStatus(s.businessId, "active");
    expect(await open(guest.token)).toEqual(short);
  });
});

describe("an order whose customer was deleted", () => {
  it("opens in full only for the seller, and forgets its browsers", async () => {
    const s = await store();
    const order = await place(s);
    await withBusiness(s.businessId, s.userId, ({ tx }) =>
      tx.execute(sql`select app.delete_guest_order_details(${phone})`),
    );
    expect(await browsers(order.id)).toBe(0);
    expect(await open(order.token, null, order.browser)).toMatchObject({
      ...{ viewer: null, way_in: null, customer_initial: null, shown: true },
    });
    expect(await check(order.token, phone)).toBe("refused");
    expect((await open(order.token, s.userId))?.viewer).toBe("seller");
    await setStatus(s.businessId, "suspended");
    expect(filled(await open(order.token, s.userId))).toEqual(["amounts_shown", "shown"]);
  });
});

describe("the table and the internal functions", () => {
  it("cannot be reached by the app, even by the seller", async () => {
    const s = await store();
    const order = await place(s);
    const hash = secret();
    for (const query of [
      sql`select * from order_access`,
      sql`insert into order_access (business_id, order_id, secret_hash, granted_by, expires_at)
        values (${s.businessId}, ${order.id}, ${hash}, 'number', now() + interval '1 day')`,
      sql`update order_access set expires_at = now()`,
      sql`delete from order_access`,
      sql`select app.order_viewer(${order.id}::uuid, ${hash})`,
      sql`select app.recognise_browser(${order.token}, ${hash}, 'number', interval '1 day')`,
      sql`select app.recognise_buyer(${order.token}, ${hash})`,
      sql`update orders set token = ${randomBytes(32).toString("base64url")}`,
      sql`insert into order_activity (business_id, order_id, actor_user_id, kind)
        values (${s.businessId}, ${order.id}, ${s.userId}, 'link_replaced')`,
    ]) {
      await expectDatabaseError(
        withBusiness(s.businessId, s.userId, ({ tx }) => tx.execute(query)),
        /permission denied|row-level security/,
      );
    }
  });
});
